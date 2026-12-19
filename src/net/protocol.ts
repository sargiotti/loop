// Mensajes de la Carrera en red (H3-03). Sin DOM ni three. Todo es JSON; los snapshots van compactos
// (karts y racers como arreglos de números) para que a 20 Hz con 8 karts pesen poco.
import type { KartInput, KartState } from '../sim/kart';
import type { Race, RacePhase } from '../sim/race';
import type { SimState } from '../sim/loop';

export const SNAP_HZ = 20;
export const KINDS = {
  input: 'input',
  start: 'start',
  snap: 'snap',
  restart: 'restart',
  ping: 'ping',
  pong: 'pong',
} as const;

export interface InputMsg {
  seq: number;
  throttle: 0 | 1;
  brake: 0 | 1;
  steer: number;
  drift: boolean;
}

export interface SlotInfo {
  id: string; // PeerId
  name: string;
}
// `slots[i]` = Jugador dueño del kart i. Los Espectadores no aparecen.
export interface StartMsg {
  slots: SlotInfo[];
  seed: number;
}

export interface KartSnap {
  x: number;
  z: number;
  heading: number;
  vx: number;
  vz: number;
  steerSmooth: number;
  driftSlide: number;
  drifting: boolean;
  driftLevel: number;
  boosting: boolean;
  yawRate: number;
  impact: number;
  offTrack: boolean;
}
export interface RacerSnap {
  lap: number;
  progress: number;
  finished: boolean;
  finishTime: number;
  lapTimes: number[];
}
export interface Snap {
  epoch: number; // sube en cada restart; el Invitado ignora snaps de otra época
  t: number; // ms de simulación del Anfitrión desde la parrilla
  phase: RacePhase;
  countdownLeft: number;
  raceTime: number;
  karts: KartSnap[];
  racers: RacerSnap[];
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const b = (v: boolean): 0 | 1 => (v ? 1 : 0);
const PHASES: RacePhase[] = ['countdown', 'racing', 'finished'];

export function encodeInput(seq: number, i: KartInput): InputMsg {
  return { seq, throttle: i.throttle, brake: i.brake, steer: r3(i.steer), drift: i.drift };
}

// Valida lo que llega por red: nunca confiar en el formato.
export function decodeInput(data: unknown): (KartInput & { seq: number }) | null {
  const d = data as Partial<Record<keyof InputMsg, unknown>> | null;
  if (!d || typeof d !== 'object') return null;
  if (typeof d.seq !== 'number' || !Number.isSafeInteger(d.seq) || typeof d.steer !== 'number' || !Number.isFinite(d.steer)) return null;
  return {
    seq: d.seq,
    throttle: d.throttle ? 1 : 0,
    brake: d.brake ? 1 : 0,
    steer: Math.max(-1, Math.min(1, d.steer)),
    drift: !!d.drift,
  };
}

function kartToArr(k: KartState): number[] {
  return [
    r3(k.x), r3(k.z), r3(k.heading), r3(k.vx), r3(k.vz), r3(k.steerSmooth), r3(k.driftSlide),
    b(k.drifting), k.driftLevel, b(k.boostTimeLeft > 0), r3(k.yawRate), r3(k.impact), b(k.offTrack),
  ];
}

export function encodeSnap(sim: SimState, t: number, epoch = 0): unknown {
  const race = sim.race;
  return {
    epoch,
    t: Math.round(t),
    phase: PHASES.indexOf(race.phase),
    countdownLeft: r3(race.countdownLeft),
    raceTime: r3(sim.raceTime),
    karts: sim.karts.map(kartToArr),
    racers: race.racers.map((r) => [r.lap, r3(r.progress), b(r.finished), r3(r.finishTime), r.lapTimes.map(r3)]),
  };
}

const isNums = (a: unknown, n: number): a is number[] =>
  Array.isArray(a) && a.length >= n && a.every((v) => typeof v === 'number' && Number.isFinite(v));

export function decodeSnap(data: unknown): Snap | null {
  const d = data as Record<string, unknown> | null;
  if (!d || typeof d !== 'object') return null;
  const { epoch, t, phase, countdownLeft, raceTime, karts, racers } = d;
  if (typeof epoch !== 'number' || !Number.isSafeInteger(epoch)) return null;
  if (typeof t !== 'number' || typeof countdownLeft !== 'number' || typeof raceTime !== 'number') return null;
  if (typeof phase !== 'number' || !PHASES[phase]) return null;
  if (!Array.isArray(karts) || !Array.isArray(racers) || karts.length !== racers.length) return null;
  const outKarts: KartSnap[] = [];
  for (const k of karts) {
    if (!isNums(k, 13)) return null;
    outKarts.push({
      x: k[0], z: k[1], heading: k[2], vx: k[3], vz: k[4], steerSmooth: k[5], driftSlide: k[6],
      drifting: !!k[7], driftLevel: k[8], boosting: !!k[9], yawRate: k[10], impact: k[11], offTrack: !!k[12],
    });
  }
  const outRacers: RacerSnap[] = [];
  for (const r of racers) {
    if (!Array.isArray(r) || !isNums(r.slice(0, 4), 4) || !isNums(r[4], 0)) return null;
    outRacers.push({ lap: r[0], progress: r[1], finished: !!r[2], finishTime: r[3], lapTimes: r[4] });
  }
  return { epoch, t, phase: PHASES[phase], countdownLeft, raceTime, karts: outKarts, racers: outRacers };
}

export function decodeStart(data: unknown): StartMsg | null {
  const d = data as Partial<StartMsg> | null;
  if (!d || !Array.isArray(d.slots) || d.slots.length < 1 || d.slots.length > 8) return null;
  const slots: SlotInfo[] = [];
  for (const s of d.slots) {
    if (!s || typeof s.id !== 'string' || typeof s.name !== 'string') return null;
    slots.push({ id: s.id, name: s.name.slice(0, 16) });
  }
  return { slots, seed: typeof d.seed === 'number' ? d.seed : 0 };
}

// Race a partir de un Snap (para el HUD del Invitado). Los campos que el HUD no usa quedan en su valor inicial.
export function raceFromSnap(snap: Snap, into: Race): Race {
  into.phase = snap.phase;
  into.countdownLeft = snap.countdownLeft;
  snap.racers.forEach((s, i) => {
    const r = into.racers[i];
    r.lap = s.lap;
    r.progress = s.progress;
    r.finished = s.finished;
    r.finishTime = s.finishTime;
    r.lapTimes = s.lapTimes;
  });
  return into;
}
