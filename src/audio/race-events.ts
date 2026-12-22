// Qué pasa en la Carrera, en términos de sonido (S-02): semáforo, Ítems, vueltas y llegada. Puro: sin Web Audio.
// Compara el estado que se ve en pantalla con el del frame anterior; no toca la sim ni el protocolo, así que sirve
// igual en práctica, Anfitrión, Invitado y Espectador.
import { computePositions, raceConfig } from '../sim/race';
import type { RacePhase, Racer } from '../sim/race';
import type { ItemObject } from '../sim/items';
import { createHazardPose, hazardAt } from '../sim/hazards';
import type { Hazard } from '../sim/track';

export interface Spot {
  x: number;
  y: number;
  z: number;
}
export interface RaceInput {
  phase: RacePhase;
  countdownLeft: number;
  raceTime: number;
  racers: Racer[];
  focus: number;
  item: { item: unknown; roll: number } | undefined;
  boxes: readonly boolean[];
  boxSpots: readonly Spot[];
  objects: readonly ItemObject[];
  karts: readonly (Spot & { spinning: boolean; respawning: boolean; trick?: number })[];
  hazards?: readonly Hazard[]; // campana y camión de la Pista
}

export type RaceEventKind =
  | 'light' | 'go' | 'box' | 'roll' | 'got' | 'throw' | 'drop' | 'bounce' | 'nutHit' | 'oilHit'
  | 'lap' | 'lastLap' | 'finish' | 'respawn' | 'trick' | 'toll' | 'horn' | 'bellHit' | 'truckHit';
export interface RaceEvent {
  kind: RaceEventKind;
  own: boolean; // del kart en cámara: suena entero; si no, según la distancia a (x, y, z)
  x: number;
  y: number;
  z: number;
  n: number; // light: número en pantalla · lap: vuelta completada · finish: puesto
}

export interface MusicCue {
  mode: 'grid' | 'race' | 'calm';
  lastLap: boolean;
}

const LIGHT_SLACK = 0.7; // s: hasta acá de empezada la cuenta, la primera luz todavía se oye
const STALL = 0.5; // s: un frame más largo que esto no cuenta lo que pasó en el medio
const PAIR_WAIT = 0.25; // s entre que desaparece un objeto y empieza el Trompo (o al revés)
const HIT_REACH = 7; // m
const HAZARD_REACH = 5; // m: un Trompo que empieza así de cerca de un Peligro es suyo
const BOUNCE_TURN = 0.15; // rad: la Tuerca vuela derecho; si cambia de rumbo, rebotó

export function createRaceEvents() {
  let fresh = true;
  let phase: RacePhase = 'countdown';
  let countdownLeft = 0;
  let raceTime = 0;
  let light = 0;
  let focus = -1;
  let laps = 0;
  let finished = false;
  let roll = 0;
  let respawning = false;
  let lastLap = false;
  let done = false;
  let boxes: boolean[] = [];
  let spinning: boolean[] = [];
  const objects = new Map<number, ItemObject & { seen: number }>();
  let gone: { o: ItemObject; left: number }[] = [];
  let spins: { kart: number; left: number }[] = [];
  let tick = 0;
  const pose = createHazardPose();
  let tricking: boolean[] = [];
  let sides: number[] = []; // de cada Peligro: lado de la campana, o si el camión está avisando

  const place = (input: RaceInput): number => computePositions(input.racers).indexOf(input.racers[input.focus]) + 1;

  return {
    reset(): void {
      fresh = true;
    },
    update(input: RaceInput, dt: number, emit: (e: RaceEvent) => void): MusicCue {
      const racer = input.racers[input.focus];
      const me = input.karts[input.focus];
      if (!racer || !me) return { mode: 'grid', lastLap: false };
      const send = (kind: RaceEventKind, at: Spot, own: boolean, n = 0): void => emit({ kind, own, x: at.x, y: at.y, z: at.z, n });
      // Carrera nueva: la cuenta volvió a empezar o el reloj fue para atrás.
      const again = input.raceTime < raceTime - 0.5 || (input.phase === 'countdown' && (phase !== 'countdown' || input.countdownLeft > countdownLeft + 0.5));
      const baseline = fresh || again || dt > STALL;
      if (fresh || again) {
        lastLap = false;
        done = false;
        light = 0;
      }

      // Semáforo: un golpe por cada número que se ve y otro al largar.
      if (input.phase === 'countdown') {
        const n = Math.max(1, Math.ceil(input.countdownLeft));
        const fromStart = input.countdownLeft > raceConfig.countdown - LIGHT_SLACK;
        if (n !== light && (!(fresh || again) || fromStart)) send('light', me, true, n);
        light = n;
      } else if (!baseline && phase === 'countdown' && input.phase === 'racing') send('go', me, true);

      // Vueltas y llegada del kart en cámara. Al cambiar de kart (Espectador) solo se toma nota.
      const count = racer.lapTimes.length;
      const same = !baseline && focus === input.focus;
      const over = racer.finished || input.phase === 'finished';
      if (same && count > laps && !racer.finished) {
        if (count === raceConfig.laps - 1 && !lastLap) send('lastLap', me, true, count);
        else send('lap', me, true, count);
      }
      if (same && over && !finished && !done) send('finish', me, true, place(input));
      lastLap ||= count >= raceConfig.laps - 1;
      done ||= over;

      // Ítem propio: sorteo y resultado.
      const rolling = input.item?.roll ?? 0;
      if (same && rolling > 0 && roll === 0) send('roll', me, true);
      if (same && rolling === 0 && roll > 0 && input.item?.item) send('got', me, true);
      if (same && me.respawning && !respawning) send('respawn', me, true);

      // Cajas tomadas: la del kart que está más cerca.
      if (!baseline && boxes.length === input.boxes.length) {
        for (let i = 0; i < input.boxes.length; i++) {
          const b = input.boxSpots[i];
          if (!boxes[i] || input.boxes[i] || !b) continue;
          let near = 0;
          let best = Infinity;
          input.karts.forEach((k, j) => {
            const d = Math.hypot(k.x - b.x, k.z - b.z);
            if (d < best) {
              best = d;
              near = j;
            }
          });
          send('box', b, near === input.focus);
        }
      }

      // Tuercas y Aceite.
      tick++;
      for (const o of input.objects) {
        const prev = objects.get(o.id);
        const at = { x: o.x, y: o.y ?? me.y, z: o.z };
        if (!baseline) {
          if (!prev) send(o.kind === 'bolt' ? 'throw' : 'drop', at, o.owner === input.focus);
          else if (o.kind === 'bolt' && Math.abs(Math.atan2(Math.sin(o.heading - prev.heading), Math.cos(o.heading - prev.heading))) > BOUNCE_TURN) {
            send('bounce', at, o.owner === input.focus);
          }
        }
        objects.set(o.id, { ...o, seen: tick });
      }
      for (const [id, o] of objects) {
        if (o.seen === tick) continue;
        objects.delete(id);
        if (!baseline) gone.push({ o, left: PAIR_WAIT });
      }
      // Peligros: la campana suena al pasar por el medio; el camión toca bocina antes de salir.
      const spots = (input.hazards ?? []).map((h, i) => {
        hazardAt(h, input.raceTime, pose);
        const at = { x: h.x + h.tz * pose.lat, y: h.y, z: h.z - h.tx * pose.lat };
        const side = h.kind === 'bell' ? Math.sign(pose.lat) : pose.warn ? pose.dir : 0;
        if (!baseline && input.phase === 'racing' && side !== 0 && side !== sides[i]) send(h.kind === 'bell' ? 'toll' : 'horn', at, false);
        sides[i] = side;
        return { ...at, kind: h.kind };
      });
      input.karts.forEach((k, i) => {
        if (!baseline && k.spinning && !spinning[i]) {
          const by = spots.find((s) => Math.hypot(k.x - s.x, k.z - s.z) < HAZARD_REACH);
          if (by) send(by.kind === 'bell' ? 'bellHit' : 'truckHit', k, i === input.focus);
          else spins.push({ kart: i, left: PAIR_WAIT });
        }
        spinning[i] = k.spinning;
        const trick = (k.trick ?? 0) !== 0;
        if (!baseline && trick && !tricking[i]) send('trick', k, i === input.focus);
        tricking[i] = trick;
      });
      if (baseline) {
        gone = [];
        spins = [];
      }
      // Un objeto que desaparece junto a un Trompo que empieza es un impacto; si no, venció y no suena.
      gone = gone.filter((g) => {
        const i = spins.findIndex((s) => Math.hypot(input.karts[s.kart].x - g.o.x, input.karts[s.kart].z - g.o.z) < HIT_REACH);
        if (i >= 0) {
          const s = spins.splice(i, 1)[0];
          send(g.o.kind === 'bolt' ? 'nutHit' : 'oilHit', input.karts[s.kart], s.kart === input.focus);
          return false;
        }
        return (g.left -= dt) > 0;
      });
      spins = spins.filter((s) => (s.left -= dt) > 0);

      fresh = false;
      phase = input.phase;
      countdownLeft = input.countdownLeft;
      raceTime = input.raceTime;
      focus = input.focus;
      laps = count;
      finished = over;
      roll = rolling;
      respawning = me.respawning;
      boxes = input.boxes.slice();
      return { mode: phase === 'countdown' ? 'grid' : done ? 'calm' : 'race', lastLap };
    },
  };
}
