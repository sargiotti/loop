// Mensajes de la Carrera en red (H3-03). Sin DOM ni three. Todo es JSON; los snapshots van compactos
// (karts y racers como arreglos de números) para que a 20 Hz con 8 karts pesen poco.
import type { KartInput, KartState } from '../sim/kart';
import type { Race, RacePhase } from '../sim/race';
import type { SimState } from '../sim/loop';
import { ITEM_KINDS, itemConfig, MAX_BOXES, MAX_OBJECTS } from '../sim/items';
import { DEFAULT_TRACK, isTrackId } from '../tracks';
import type { ItemKind, ItemObject, KartItem } from '../sim/items';
import type { RaceMode } from '../sim/tournament';
import { isCharacter } from '../characters';
import type { CharacterId } from '../characters';
import { tournamentConfig } from '../sim/tournament';

export const SNAP_HZ = 20;
export const KINDS = {
  input: 'input',
  start: 'start',
  snap: 'snap',
  restart: 'restart',
  tournament: 'tournament',
  slotBot: 'slotBot',
  loaded: 'loaded',
  loading: 'loading',
  ping: 'ping',
  pong: 'pong',
} as const;

// Largada sincronizada (P-04): el Anfitrión espera a que todos los Jugadores carguen la Pista.
export const LOAD_LIMIT_MS = 20000; // reloj real desde `start` o `restart`: después larga sin los que faltan
export const LOAD_RESEND_MS = 500; // cada cuánto se repiten `loaded` y `loading` durante la espera
export const START_FADE_MS = 300; // fundido de la pantalla de carga: la cuenta regresiva arranca cuando termina

export interface InputMsg {
  seq: number;
  throttle: 0 | 1;
  brake: 0 | 1;
  steer: number;
  drift: boolean;
  item: boolean;
  epoch?: number; // Carrera a la que pertenece `log`
  log?: number[][]; // últimos cambios de control: [paso del Anfitrión en que rige, bits, steer]. Se repiten: un mensaje perdido no importa
}
export interface TimedInput {
  at: number;
  input: KartInput;
}
export const LOG_STEPS = 30; // medio segundo de cambios en cada mensaje

export interface SlotInfo {
  id: string; // PeerId (los Bots usan `bot:N`)
  name: string;
  bot?: boolean; // lo maneja la IA del Anfitrión; los Invitados no la corren
  character?: CharacterId; // solo aspecto
}
// `slots[i]` = Jugador (o Bot) dueño del kart i. Los Espectadores no aparecen.
export interface StartMsg {
  slots: SlotInfo[];
  seed: number;
  mode: RaceMode;
  race: number; // Carrera del Torneo, 1-based (1 en Carrera única)
  total: number; // Carreras del Torneo (1 en Carrera única)
  points: number[]; // tabla: Puntos por slot (vacía en Carrera única)
  track: string; // id de la Pista de esta Carrera
}

// Estado del Torneo que ve el Invitado (el Anfitrión es el dueño).
export interface TournamentView {
  race: number; // 1-based
  total: number; // Carreras del Torneo
  points: number[]; // total por slot
  gained: number[] | null; // Puntos de la Carrera recién cerrada (null: en curso)
  lastOrder: number[]; // slots en orden de llegada de la Carrera recién cerrada
  done: boolean;
}
// Mensaje `tournament`: tabla tras cada Carrera.
export interface TournamentMsg {
  race: number;
  total: number;
  points: number[];
  gained: number[];
  lastOrder: number[];
  done: boolean;
}

const MAX_RACES = 16;
const MAX_POINTS = 1000;
export const isPoints = (a: unknown, n?: number): a is number[] =>
  Array.isArray(a) && a.length <= 8 && (n === undefined || a.length === n) &&
  a.every((v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= MAX_POINTS);
export const isPermutation = (a: unknown, n: number): a is number[] =>
  Array.isArray(a) && a.length === n && new Set(a).size === n && a.every((v) => Number.isSafeInteger(v) && v >= 0 && v < n);
const isRace = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= MAX_RACES;

export function decodeTournament(data: unknown, slotCount?: number): TournamentMsg | null {
  const d = data as Partial<Record<keyof TournamentMsg, unknown>> | null;
  if (!d || typeof d !== 'object') return null;
  if (!isRace(d.race) || !isRace(d.total) || d.race > d.total || typeof d.done !== 'boolean') return null;
  if (!isPoints(d.points, slotCount) || !isPoints(d.gained, d.points.length) || d.points.length < 1) return null;
  if (!isPermutation(d.lastOrder, d.points.length)) return null;
  const maxGain = Math.max(...tournamentConfig.points);
  if (d.gained.some((g) => g > maxGain)) return null;
  return { race: d.race, total: d.total, points: d.points, gained: d.gained, lastOrder: d.lastOrder, done: d.done };
}

// Mensaje `loaded { epoch }`: el Jugador terminó de cargar la Pista de esa Carrera. Devuelve el epoch o null.
export function decodeLoaded(data: unknown): number | null {
  const e = (data as { epoch?: unknown } | null)?.epoch;
  return typeof e === 'number' && Number.isSafeInteger(e) && e >= 0 ? e : null;
}

// Mensaje `loading`: slots que todavía cargan y ms hasta el límite. Sin slots: la largada ya empieza.
export interface LoadingMsg {
  epoch: number;
  slots: number[];
  left: number;
}
export function decodeLoading(data: unknown, slotCount: number): LoadingMsg | null {
  const d = data as Partial<Record<keyof LoadingMsg, unknown>> | null;
  const epoch = decodeLoaded(data);
  if (!d || epoch === null || !Array.isArray(d.slots) || d.slots.length > slotCount || new Set(d.slots).size !== d.slots.length) return null;
  if (!d.slots.every((v) => Number.isSafeInteger(v) && v >= 0 && v < slotCount)) return null;
  if (typeof d.left !== 'number' || !Number.isFinite(d.left)) return null;
  return { epoch, slots: d.slots as number[], left: Math.max(0, Math.min(LOAD_LIMIT_MS, d.left)) };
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
  nitro: boolean; // el impulso en curso es Nitro (llama grande)
  item: ItemKind | null;
  itemRoll: number; // s de ruleta restantes
  spinTime: number; // s de Trompo restantes
  y: number; // altura (Pistas 3D)
  vy: number;
  branch: number; // rama de la Pista (0 = principal)
  hint: number; // índice de muestra en esa rama
  airborne: boolean;
  respawnTime: number; // s de penalización restantes
  trick: number; // pirueta en curso: s que faltan, con signo
  input?: KartInput; // control que tenía en ese paso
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
  t: number; // ms del reloj del Anfitrión desde la parrilla (corre también mientras espera a que carguen)
  phase: RacePhase;
  countdownLeft: number;
  raceTime: number;
  karts: KartSnap[];
  racers: RacerSnap[];
  boxes: number; // máscara de bits: bit i = caja i activa
  me?: { kart: KartState; item: KartItem }; // solo para el dueño del kart: el estado completo, para predecir
  objects: ItemObject[]; // Tuercas y manchas, máx. MAX_OBJECTS: [kind, x, z, heading, owner, life, speed, id, y]
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const b = (v: boolean): 0 | 1 => (v ? 1 : 0);
const PHASES: RacePhase[] = ['countdown', 'racing', 'finished'];

export function encodeInput(seq: number, i: KartInput): InputMsg {
  return { seq, throttle: i.throttle, brake: i.brake, steer: r3(i.steer), drift: i.drift, item: i.item };
}

const bitsOf = (i: KartInput): number => i.throttle | (i.brake << 1) | (b(i.drift) << 2) | (b(i.item) << 3);
const inputOf = (bits: number, steer: number): KartInput => ({
  throttle: bits & 1 ? 1 : 0, brake: bits & 2 ? 1 : 0, drift: (bits & 4) !== 0, item: (bits & 8) !== 0, steer: Math.max(-1, Math.min(1, steer)),
});
export const encodeLog = (log: TimedInput[]): number[][] => log.map((e) => [e.at, bitsOf(e.input), r3(e.input.steer)]);
export function decodeLog(data: unknown): { epoch: number; log: TimedInput[] } | null {
  const d = data as { epoch?: unknown; log?: unknown } | null;
  if (!d || typeof d.epoch !== 'number' || !Array.isArray(d.log) || d.log.length > LOG_STEPS + 2) return null;
  const log: TimedInput[] = [];
  for (const e of d.log) {
    if (!isNums(e, 3) || !Number.isSafeInteger(e[0]) || !Number.isSafeInteger(e[1])) return null;
    log.push({ at: e[0], input: inputOf(e[1], e[2]) });
  }
  return { epoch: d.epoch, log };
}

// Estado completo de un kart, en orden fijo.
const FLAGS = ['drifting', 'driftLocked', 'offTrack', 'airborne', 'trickDone', 'rampJump', 'driftHeld'] as const;
const NUMBERS = [
  'x', 'z', 'heading', 'vx', 'vz', 'trackHint', 'driftDir', 'driftCharge', 'driftLevel', 'driftSlide', 'boostTimeLeft', 'boostExtra', 'yawRate', 'steerSmooth',
  'impact', 'accelLong', 'spinTime', 'spinImmune', 'y', 'vy', 'airTime', 'branch', 'groundY', 'safeBranch', 'safeIndex', 'respawnTime', 'respawnSpeed',
  'trick', 'trickPress', 'wallTurn', 'wallHeading', 'wallSpeed', 'wallTouch', 'wrongTime', 'autoTurn', 'stuckTime', 'held',
] as const;
// Si KartState crece y el campo no está arriba, esto no compila.
type Missing = Exclude<keyof KartState, (typeof FLAGS)[number] | (typeof NUMBERS)[number]>;
const complete: [Missing] extends [never] ? true : Missing = true;
void complete;
const r5 = (n: number): number => Math.round(n * 1e5) / 1e5;
export const encodeMe = (k: KartState, i: KartItem): unknown => ({
  k: [...NUMBERS.map((f) => r5(k[f])), ...FLAGS.map((f) => b(k[f]))],
  i: [itemCode(i.item), r3(i.roll), b(i.held)],
});
const INDEXES = new Set<string>(['trackHint', 'safeIndex', 'branch', 'safeBranch']);
function decodeMe(data: unknown): Snap['me'] {
  const d = data as { k?: unknown; i?: unknown } | null | undefined;
  if (!d || !isNums(d.k, NUMBERS.length + FLAGS.length) || !isNums(d.i, 3)) return undefined;
  const a = d.k;
  const out: Record<string, number | boolean> = {};
  NUMBERS.forEach((f, j) => (out[f] = INDEXES.has(f) ? Math.max(0, Math.min(f.endsWith('ranch') ? MAX_BRANCH : MAX_HINT, Math.round(a[j]))) : a[j]));
  FLAGS.forEach((f, j) => (out[f] = !!a[NUMBERS.length + j]));
  return { kart: out as unknown as KartState, item: { item: ITEM_KINDS[d.i[0] - 1] ?? null, roll: d.i[1], pending: null, held: !!d.i[2] } };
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
    item: !!d.item,
  };
}

// Índice de ItemKind en el snap: 0 = sin Ítem.
const itemCode = (i: ItemKind | null): number => (i ? ITEM_KINDS.indexOf(i) + 1 : 0);

function kartToArr(k: KartState): number[] {
  return [
    r3(k.x), r3(k.z), r3(k.heading), r3(k.vx), r3(k.vz), r3(k.steerSmooth), r3(k.driftSlide),
    b(k.drifting), k.driftLevel, b(k.boostTimeLeft > 0), r3(k.yawRate), r3(k.impact), b(k.offTrack),
    b(k.boostExtra > 0), 0, 0, r3(k.spinTime),
    r3(k.y), r3(k.vy), k.branch, k.trackHint, b(k.airborne), r3(k.respawnTime), r3(k.trick),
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
    karts: sim.karts.map((k, i) => {
      const a = kartToArr(k);
      a[14] = itemCode(sim.kartItems[i].item);
      a[15] = r3(sim.kartItems[i].roll);
      a.push(bitsOf(sim.inputs[i]), r3(sim.inputs[i].steer));
      return a;
    }),
    racers: race.racers.map((r) => [r.lap, r3(r.progress), b(r.finished), r3(r.finishTime), r.lapTimes.map(r3)]),
    boxes: sim.boxes.reduce((m, bx, i) => (bx.cooldown <= 0 ? m | (1 << i) : m), 0),
    objects: sim.objects.slice(0, MAX_OBJECTS).map((o) => [itemCode(o.kind), r3(o.x), r3(o.z), r3(o.heading), o.owner, r3(o.life), r3(o.speed), o.id, r3(o.y ?? 0)]),
  };
}

const isNums = (a: unknown, n: number): a is number[] =>
  Array.isArray(a) && a.length >= n && a.every((v) => typeof v === 'number' && Number.isFinite(v));

const MAX_BRANCH = 7;
const MAX_HINT = 4000;
const clampNum = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
// Campos 3D del kart (opcionales: un snap viejo no los trae). Todo se acota: nunca confiar en el formato.
function decodeVertical(k: number[]): Pick<KartSnap, 'y' | 'vy' | 'branch' | 'hint' | 'airborne' | 'respawnTime' | 'trick'> {
  if (k.length < 23) return { y: 0, vy: 0, branch: 0, hint: 0, airborne: false, respawnTime: 0, trick: 0 };
  return {
    y: clampNum(k[17], -200, 200),
    vy: clampNum(k[18], -200, 200),
    branch: Number.isSafeInteger(k[19]) ? clampNum(k[19], 0, MAX_BRANCH) : 0,
    hint: Number.isSafeInteger(k[20]) ? clampNum(k[20], 0, MAX_HINT) : 0,
    airborne: !!k[21],
    respawnTime: clampNum(k[22], 0, 30),
    trick: k.length > 23 ? clampNum(k[23], -2, 2) : 0,
  };
}

export function decodeSnap(data: unknown): Snap | null {
  const d = data as Record<string, unknown> | null;
  if (!d || typeof d !== 'object') return null;
  const { epoch, t, phase, countdownLeft, raceTime, karts, racers, boxes, objects } = d;
  if (typeof epoch !== 'number' || !Number.isSafeInteger(epoch)) return null;
  if (typeof t !== 'number' || typeof countdownLeft !== 'number' || typeof raceTime !== 'number') return null;
  if (typeof phase !== 'number' || !PHASES[phase]) return null;
  if (!Array.isArray(karts) || !Array.isArray(racers) || karts.length !== racers.length) return null;
  if (typeof boxes !== 'number' || !Number.isSafeInteger(boxes) || boxes < 0 || boxes >= 2 ** MAX_BOXES) return null;
  if (!Array.isArray(objects) || objects.length > MAX_OBJECTS) return null;
  const outKarts: KartSnap[] = [];
  for (const k of karts) {
    if (!isNums(k, 17) || k[14] < 0 || k[14] > ITEM_KINDS.length) return null;
    outKarts.push({
      x: k[0], z: k[1], heading: k[2], vx: k[3], vz: k[4], steerSmooth: k[5], driftSlide: k[6],
      drifting: !!k[7], driftLevel: k[8], boosting: !!k[9], yawRate: k[10], impact: k[11], offTrack: !!k[12],
      nitro: !!k[13], item: k[14] ? ITEM_KINDS[k[14] - 1] : null, itemRoll: k[15], spinTime: Math.max(0, Math.min(itemConfig.spinTime * 2, k[16])),
      ...decodeVertical(k),
      ...(k.length > 25 ? { input: inputOf(k[24], k[25]) } : {}),
    });
  }
  const outRacers: RacerSnap[] = [];
  for (const r of racers) {
    if (!Array.isArray(r) || !isNums(r.slice(0, 4), 4) || !isNums(r[4], 0)) return null;
    outRacers.push({ lap: r[0], progress: r[1], finished: !!r[2], finishTime: r[3], lapTimes: r[4] });
  }
  const outObjects: ItemObject[] = [];
  for (const o of objects) {
    if (!isNums(o, 8) || o[0] < 1 || o[0] > ITEM_KINDS.length || !Number.isSafeInteger(o[7])) return null;
    const kind = ITEM_KINDS[o[0] - 1];
    const speed = Math.max(0, Math.min(200, o[6]));
    if (kind === 'oil' && speed !== 0) continue; // las manchas no se mueven
    outObjects.push({ kind, x: o[1], z: o[2], heading: o[3], owner: o[4], life: o[5], speed, bounces: 0, id: o[7], y: o.length > 8 ? clampNum(o[8], -200, 200) : 0 });
  }
  return { epoch, t, phase: PHASES[phase], countdownLeft, raceTime, karts: outKarts, racers: outRacers, boxes, objects: outObjects, me: decodeMe(d.me) };
}

// `slotBot { slot }`: el kart `slot` pasó a manos de un Bot de reemplazo. Devuelve el slot o null.
export function decodeSlotBot(data: unknown, slotCount: number): number | null {
  const s = (data as { slot?: unknown } | null)?.slot;
  return typeof s === 'number' && Number.isSafeInteger(s) && s >= 0 && s < slotCount ? s : null;
}

export function decodeStart(data: unknown): StartMsg | null {
  const d = data as Partial<StartMsg> | null;
  if (!d || !Array.isArray(d.slots) || d.slots.length < 1 || d.slots.length > 8) return null;
  const slots: SlotInfo[] = [];
  for (const s of d.slots) {
    if (!s || typeof s.id !== 'string' || typeof s.name !== 'string') return null;
    const slot: SlotInfo = { id: s.id, name: s.name.slice(0, 16) };
    if (s.bot === true) slot.bot = true;
    if (isCharacter(s.character)) slot.character = s.character;
    slots.push(slot);
  }
  const raw = d as { mode?: unknown; race?: unknown; points?: unknown };
  const seed = typeof d.seed === 'number' ? d.seed : 0;
  const track = isTrackId(d.track) ? d.track : DEFAULT_TRACK;
  if (raw.mode !== 'tournament') return { slots, seed, mode: 'single', race: 1, total: 1, points: [], track };
  const total = (raw as { total?: unknown }).total;
  if (!isRace(raw.race) || !isRace(total) || raw.race > total || !isPoints(raw.points, slots.length)) return null;
  return { slots, seed, mode: 'tournament', race: raw.race, total, points: raw.points, track };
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
