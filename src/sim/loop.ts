// Simulación de paso fijo (60 Hz). Sin imports de three ni del DOM.
import type { Track } from './track';
import { createKart, NO_INPUT, stepKart } from './kart';
import type { KartInput, KartState } from './kart';
import { kartConfig } from './kartConfig';
import type { KartConfig } from './kartConfig';
import { createBoxes, createKartItem, KART_LEVEL_GAP, stepItems } from './items';
import type { ItemBox, ItemObject, KartItem } from './items';
import { computePositions, createRace, gridPose, gridSlot, isRaceOver, raceConfig, startRace, stepRace } from './race';
import type { Race } from './race';
import { queryTrack } from './track';
import { stepHazards } from './hazards';
import { botConfig, botInput, createBotState } from './bot';
import type { BotState } from './bot';

export const STEP_SECONDS = 1 / 60;
const STOP_SPEED = 0.05; // m/s: por debajo, el kart terminado queda quieto
export const KART_RADIUS = 0.9; // m: círculo de choque entre karts

export interface SimState {
  track: Track;
  karts: KartState[]; // uno por Corredor, mismo índice que race.racers
  prevKarts: KartState[]; // estado del paso anterior, para interpolar al renderizar
  inputs: KartInput[]; // un control por Corredor (el Anfitrión los llena con lo que llega por red)
  race: Race;
  raceTime: number; // s de Carrera (se detiene al terminar)
  seed: number; // semilla inicial del sorteo de Ítems
  rng: { s: number }; // estado del generador (mulberry32)
  boxes: ItemBox[]; // Cajas de Ítems
  kartItems: KartItem[]; // Ítem de cada Corredor (mismo índice que karts)
  objectIds: { n: number }; // contador de ids de objetos
  bots: (BotState | null)[]; // piloto de cada Corredor que es Bot (null = Jugador); la IA corre solo donde se simula
  objects: ItemObject[]; // objetos de Ítem sueltos en la Pista (Tuercas y manchas de Aceite)
}

// `count` karts en la parrilla, con la Carrera lista para la cuenta regresiva.
// `bots[i]` = true: el Corredor i lo maneja la IA (stepSim le pone el input). `grid[i]` = lugar de parrilla.
export function createSimState(track: Track, count = 1, seed = 1, bots: boolean[] = [], grid: number[] = []): SimState {
  const karts: KartState[] = [];
  const race = createRace(count);
  const s: number[] = [];
  for (let i = 0; i < count; i++) {
    const { back, lateral } = gridSlot(grid[i] ?? i, count, track);
    const pose = gridPose(track, back, lateral);
    const kart: KartState = {
      ...createKart(track), x: pose.x, y: pose.y, z: pose.z, heading: pose.heading, trackHint: pose.trackHint,
      groundY: pose.y, safeIndex: pose.trackHint,
    };
    karts.push(kart);
    s.push(queryTrack(track, kart.x, kart.z, kart.trackHint, 0).s);
  }
  startRace(race, s, track.length);
  return {
    track,
    karts,
    prevKarts: karts.map((k) => ({ ...k })),
    inputs: karts.map(() => ({ ...NO_INPUT })),
    race,
    raceTime: 0,
    seed,
    rng: { s: seed >>> 0 },
    boxes: createBoxes(track),
    kartItems: karts.map(() => createKartItem()),
    objects: [],
    objectIds: { n: 1 },
    bots: karts.map((_, i) => (bots[i] ? createBotState(i) : null)),
  };
}

// Carrera nueva desde la parrilla, con la misma cantidad de karts (sin recargar).
// `grid[i]` = lugar de parrilla del Corredor i (por defecto, su índice).
// Con `track` la Carrera cambia de Pista (Torneo con varias Pistas).
export function restartSim(state: SimState, grid?: number[], track?: Track): void {
  Object.assign(state, createSimState(track ?? state.track, state.karts.length, state.seed, state.bots.map((b) => !!b), grid));
}

// Le devuelve a un kart la parte `back` (0..1) de lo que el golpe (dvx, dvz) lo frenó hacia adelante.
function easeBrake(k: KartState, dvx: number, dvz: number, back: number): void {
  const fx = Math.sin(k.heading);
  const fz = Math.cos(k.heading);
  const lost = Math.min(-(dvx * fx + dvz * fz), k.vx * fx + k.vz * fz - (dvx * fx + dvz * fz)); // no más que la velocidad que traía
  if (lost <= 0) return;
  k.vx += fx * lost * back;
  k.vz += fz * lost * back;
}

// Choques entre karts: círculos iguales; se separan a mitad y rebota la componente normal. Un toque casi no frena a
// nadie: el que viene más rápido empuja al otro. La frenada crece con la fuerza del golpe, de kartHitSoft a kartHitHard.
// Pares en orden fijo (i < j): determinista.
export function collideKarts(karts: KartState[], cfg: Pick<KartConfig, 'kartBounce' | 'kartHitSoft' | 'kartHitHard' | 'kartHitLoss'>): void {
  const minDist = KART_RADIUS * 2;
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i];
      const b = karts[j];
      let dx = a.x - b.x;
      let dz = a.z - b.z;
      let d = Math.hypot(dx, dz);
      if (d >= minDist || Math.abs(a.y - b.y) > KART_LEVEL_GAP) continue; // a distinta altura (puente) no chocan
      if (d < 1e-6) {
        dx = 1;
        dz = 0;
        d = 1e-6;
      }
      const nx = dx / d;
      const nz = dz / d;
      const push = (minDist - d) / 2;
      a.x += nx * push;
      a.z += nz * push;
      b.x -= nx * push;
      b.z -= nz * push;
      const vrel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz; // < 0: se acercan
      if (vrel < 0) {
        const j2 = (-(1 + cfg.kartBounce) * vrel) / 2; // masas iguales
        a.vx += nx * j2;
        a.vz += nz * j2;
        b.vx -= nx * j2;
        b.vz -= nz * j2;
        const u = Math.max(0, Math.min(1, (-vrel - cfg.kartHitSoft) / Math.max(0.1, cfg.kartHitHard - cfg.kartHitSoft)));
        const back = (1 - cfg.kartHitLoss) * (1 - u);
        easeBrake(a, nx * j2, nz * j2, back);
        easeBrake(b, -nx * j2, -nz * j2, back);
        // Lo que se devolvió no puede volver a juntarlos: ese resto lo recibe, como empujón, el que va adelante.
        const still = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (still < 0) {
          const front = Math.sin(a.heading) * nx + Math.cos(a.heading) * nz > 0 ? a : b; // la normal apunta de b hacia a
          const dir = front === a ? -still : still;
          front.vx += nx * dir;
          front.vz += nz * dir;
        }
        const imp = -vrel;
        a.impact = Math.max(a.impact, imp);
        b.impact = Math.max(b.impact, imp);
      }
    }
  }
}

// Un paso de los karts solos: manejo, choques entre ellos y Peligros. Lo comparten la Carrera y la predicción del Invitado.
// `frees[i]` = false (terminó o la Carrera cerró): el input se ignora y el kart frena solo.
export function stepKarts(karts: KartState[], inputs: KartInput[], frees: boolean[], track: Track, raceTime: number, dt: number): void {
  karts.forEach((kart, i) => {
    stepKart(kart, frees[i] ? inputs[i] : NO_INPUT, track, kartConfig, dt);
    if (!frees[i] && Math.hypot(kart.vx, kart.vz) < STOP_SPEED) {
      kart.vx = 0;
      kart.vz = 0;
    }
  });
  collideKarts(karts, kartConfig);
  stepHazards(karts, track, raceTime, dt);
}

export function stepSim(state: SimState, dt: number): void {
  const { karts, track, race } = state;
  karts.forEach((k, i) => Object.assign(state.prevKarts[i], k));
  for (let i = 0; i < karts.length; i++) if (state.bots[i]) state.inputs[i] = botInput(state, i, botConfig);
  if (race.phase === 'countdown') {
    // Los karts no se mueven ni corre el reloj; el input se ignora.
    race.countdownLeft -= dt;
    if (race.countdownLeft <= 0) {
      race.countdownLeft = 0;
      race.phase = 'racing';
    }
  } else {
    if (race.phase === 'racing') state.raceTime += dt;
    const frees = karts.map((_, i) => race.phase === 'racing' && !race.racers[i].finished);
    stepKarts(karts, state.inputs, frees, track, state.raceTime, dt);
    if (race.phase === 'racing') {
      const order = computePositions(race.racers);
      const positions = race.racers.map((r) => order.indexOf(r));
      stepItems(karts, state.kartItems, state.boxes, state.inputs, frees, positions, state.rng, state.objects, state.objectIds, track, dt);
    }
  }
  stepRace(race, karts.map((k) => queryTrack(track, k.x, k.z, k.trackHint, k.branch).s), state.raceTime, track);
  if (race.phase === 'racing') {
    const finishTimes = race.racers.filter((r) => r.finished).map((r) => r.finishTime);
    const timedOut = finishTimes.length > 0 && state.raceTime - Math.min(...finishTimes) >= raceConfig.finishTimeout;
    if (isRaceOver(race) || timedOut) race.phase = 'finished';
  }
}

// Acumulador: el render llama a advance(ms) con el tiempo del frame y
// la simulación avanza en pasos fijos de STEP_SECONDS.
export function createFixedStepLoop(step: (dt: number) => void) {
  let acc = 0;
  return {
    advance(frameMs: number): void {
      acc += Math.min(frameMs, 250) / 1000;
      while (acc >= STEP_SECONDS) {
        step(STEP_SECONDS);
        acc -= STEP_SECONDS;
      }
    },
    // Fracción [0,1) del paso siguiente ya transcurrida.
    alpha(): number {
      return acc / STEP_SECONDS;
    },
  };
}
