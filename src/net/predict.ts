// Predicción del Invitado (N-01, sin DOM): desde el último snapshot simula acá mismo, con la física de siempre, lo que falta hasta
// el presente. Su kart usa sus propios controles, así responde al instante; los demás siguen con el último control conocido.
// Cuando llega un snapshot se vuelve a empezar desde él; la diferencia con lo que se estaba viendo se disuelve en un rato.
import { NO_INPUT } from '../sim/kart';
import type { KartInput, KartState } from '../sim/kart';
import { STEP_SECONDS, stepKarts } from '../sim/loop';
import { itemConfig, useItem } from '../sim/items';
import type { KartItem } from '../sim/items';
import { raceConfig } from '../sim/race';
import type { RacePhase } from '../sim/race';
import type { Track } from '../sim/track';
import type { KartSnap, Snap } from './protocol';

export const MAX_PREDICT_STEPS = 60; // 1 s: con la conexión cortada, más que esto es inventar
const HISTORY = 240; // pasos de controles propios que se guardan
const ERR_RATE = 7; // 1/s con que se disuelve una corrección
const ERR_SNAP = 12; // m: más que esto (reaparición) no se disimula

export const stepOf = (t: number): number => Math.round((t / 1000) / STEP_SECONDS); // paso del Anfitrión de un snapshot

interface World {
  karts: KartState[];
  prev: KartState[];
  inputs: KartInput[];
  free: boolean[];
  phase: RacePhase;
  counting: boolean; // la cuenta regresiva ya corre (el Anfitrión no espera a nadie)
  countdownLeft: number;
  raceTime: number;
  item: KartItem | null; // el del kart propio
}

interface Err { x: number; y: number; z: number; h: number }
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

// Estado de un kart ajeno: lo que no viaja se completa con lo más parecido.
export function ghostState(k: KartSnap): KartState {
  return {
    x: k.x, z: k.z, heading: k.heading, vx: k.vx, vz: k.vz, trackHint: k.hint,
    drifting: k.drifting, driftDir: k.drifting ? (k.driftSlide < 0 ? -1 : 1) : 0, driftCharge: 0, driftLevel: k.driftLevel, driftSlide: k.driftSlide,
    driftLocked: false, boostTimeLeft: k.boosting ? 0.4 : 0, boostExtra: k.nitro ? itemConfig.nitroSpeed : 0, yawRate: k.yawRate, steerSmooth: k.steerSmooth,
    impact: k.impact, accelLong: 0, offTrack: k.offTrack, spinTime: k.spinTime, spinImmune: 0,
    y: k.y, vy: k.vy, airborne: k.airborne, airTime: 0, branch: k.branch, groundY: k.y, safeBranch: k.branch, safeIndex: k.hint,
    respawnTime: k.respawnTime, respawnSpeed: 0,
    trick: k.trick, trickDone: false, rampJump: false, trickPress: 9, driftHeld: k.drifting,
    wallTurn: 0, wallHeading: 0, wallSpeed: 0, wallTouch: 0, wrongTime: 0, autoTurn: 0, stuckTime: 0, held: 0,
  };
}

export function createPredictor(self: number) {
  let w: World | null = null;
  let n = 0; // próximo paso a simular: el mundo está al comienzo de este paso
  let base = 0; // paso del snapshot del que se partió
  let errs: Err[] = [];
  const history = new Map<number, KartInput>();

  const step = (track: Track, input: KartInput): void => {
    const s = w!;
    s.karts.forEach((k, i) => Object.assign(s.prev[i], k));
    if (s.phase === 'countdown') {
      if (!s.counting) return;
      s.countdownLeft = Math.max(0, s.countdownLeft - STEP_SECONDS);
      if (s.countdownLeft <= 0) s.phase = 'racing';
      return;
    }
    if (s.phase === 'racing') s.raceTime += STEP_SECONDS;
    s.inputs[self] = input;
    stepKarts(s.karts, s.inputs, s.free, track, s.raceTime, STEP_SECONDS);
    // El Nitro propio también es inmediato. Lo que cae a la Pista lo pone el Anfitrión.
    const ki = s.item;
    if (!ki) return;
    if (ki.roll > 0) ki.roll = Math.max(0, ki.roll - STEP_SECONDS);
    const pressing = s.free[self] && input.item && s.karts[self].spinTime <= 0;
    if (pressing && !ki.held && ki.item === 'nitro' && ki.roll === 0) useItem(s.karts[self], ki, self, [], { n: 1 });
    ki.held = pressing;
  };
  const drawn = (i: number, alpha: number): Err => {
    const a = w!.prev[i];
    const b = w!.karts[i];
    return { x: a.x + (b.x - a.x) * alpha, y: a.y + (b.y - a.y) * alpha, z: a.z + (b.z - a.z) * alpha, h: a.heading + wrap(b.heading - a.heading) * alpha };
  };

  return {
    get ready() { return w !== null; },
    get step() { return n; },
    get base() { return base; },
    get world() { return w; },
    reset(): void {
      w = null;
      errs = [];
      history.clear();
    },
    // Un paso propio.
    advance(track: Track, input: KartInput): void {
      if (!w || n - base >= MAX_PREDICT_STEPS) return;
      history.set(n, input);
      history.delete(n - HISTORY);
      step(track, input);
      n++;
    },
    // Lleva el presente a `to` sin controles (arranque, o reloj que saltó).
    jump(track: Track, to: number): void {
      if (!w) return;
      while (n < to && n - base < MAX_PREDICT_STEPS) {
        history.set(n, NO_INPUT);
        step(track, NO_INPUT);
        n++;
      }
    },
    // Llegó un snapshot: se parte de él y se repiten los controles que el Anfitrión todavía no vio. `alpha`: fracción dibujada.
    sync(track: Track, snap: Snap, alpha: number): void {
      if (!snap.me) return;
      const old = w && w.karts.map((_, i) => drawn(i, alpha));
      const karts = snap.karts.map((k, i) => (i === self ? { ...snap.me!.kart } : ghostState(k)));
      for (const k of karts) {
        k.branch = Math.min(k.branch, Math.max(0, track.branches.length - 1));
        k.safeBranch = Math.min(k.safeBranch, Math.max(0, track.branches.length - 1));
      }
      const racing = snap.phase === 'racing';
      w = {
        karts,
        prev: karts.map((k) => ({ ...k })),
        inputs: snap.karts.map((k) => k.input ?? NO_INPUT),
        free: snap.racers.map((r) => (racing || snap.phase === 'countdown') && !r.finished),
        phase: snap.phase,
        counting: snap.countdownLeft < raceConfig.countdown,
        countdownLeft: snap.countdownLeft,
        raceTime: snap.raceTime,
        item: { ...snap.me.item },
      };
      base = stepOf(snap.t);
      const to = old ? Math.min(n, base + MAX_PREDICT_STEPS) : base;
      let last = NO_INPUT;
      for (n = base; n < to; n++) step(track, (last = history.get(n) ?? last));
      if (!old) {
        errs = karts.map(() => ({ x: 0, y: 0, z: 0, h: 0 }));
        return;
      }
      errs = errs.map((e, i) => {
        const now = drawn(i, alpha);
        const d = { x: old[i].x + e.x - now.x, y: old[i].y + e.y - now.y, z: old[i].z + e.z - now.z, h: wrap(old[i].h + e.h - now.h) };
        return Math.hypot(d.x, d.y, d.z) > ERR_SNAP ? { x: 0, y: 0, z: 0, h: 0 } : d;
      });
    },
    settle(seconds: number): void {
      const k = Math.exp(-ERR_RATE * seconds);
      for (const e of errs) (e.x *= k), (e.y *= k), (e.z *= k), (e.h *= k);
    },
    // Karts como se dibujan: el paso anterior y el actual, corridos por lo que falta disolver.
    frames(): { prev: KartState[]; karts: KartState[] } | null {
      if (!w) return null;
      const move = (k: KartState, i: number): KartState => ({ ...k, x: k.x + errs[i].x, y: k.y + errs[i].y, z: k.z + errs[i].z, heading: k.heading + errs[i].h });
      return { prev: w.prev.map(move), karts: w.karts.map(move) };
    },
  };
}
