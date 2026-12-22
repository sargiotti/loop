// Sesión del Invitado o Espectador (sin DOM): manda sus controles al Anfitrión y dibuja lo que este
// difunde, interpolando con retraso. No simula. ADR 0002.
import { MAX_BOXES } from '../sim/items';
import type { ItemObject } from '../sim/items';
import { createRace, raceConfig } from '../sim/race';
import { DEFAULT_TRACK, isTrackId } from '../tracks';
import type { Race } from '../sim/race';
import type { KartInput, KartState } from '../sim/kart';
import type { PeerId, Transport } from './transport';
import { isPoints, decodeLoading, decodeSlotBot, decodeSnap, decodeTournament, encodeInput, KINDS, LOAD_RESEND_MS, raceFromSnap } from './protocol';
import type { KartSnap, SlotInfo, Snap, StartMsg, TournamentView } from './protocol';

export const INTERP_DELAY_MS = 100;
export const MAX_EXTRAPOLATE_MS = 150;
const INPUT_REFRESH_MS = 100;
const PING_EVERY_MS = 2000;
const MAX_SNAPS = 60;

const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
// Rumbo por el camino corto.
export function lerpAngle(a: number, b: number, u: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * u;
}

export function interpolateKart(a: KartSnap, b: KartSnap, u: number): KartSnap {
  return {
    x: lerp(a.x, b.x, u),
    z: lerp(a.z, b.z, u),
    heading: lerpAngle(a.heading, b.heading, u),
    vx: lerp(a.vx, b.vx, u),
    vz: lerp(a.vz, b.vz, u),
    steerSmooth: lerp(a.steerSmooth, b.steerSmooth, u),
    driftSlide: lerp(a.driftSlide, b.driftSlide, u),
    yawRate: lerp(a.yawRate, b.yawRate, u),
    impact: lerp(a.impact, b.impact, u),
    y: lerp(a.y, b.y, u),
    vy: lerp(a.vy, b.vy, u),
    branch: b.branch,
    hint: b.hint,
    airborne: b.airborne,
    respawnTime: b.respawnTime,
    trick: a.trick * b.trick > 0 ? lerp(a.trick, b.trick, u) : b.trick,
    drifting: b.drifting,
    driftLevel: b.driftLevel,
    boosting: b.boosting,
    offTrack: b.offTrack,
    nitro: b.nitro,
    item: b.item,
    itemRoll: b.itemRoll,
    spinTime: b.spinTime,
  };
}

// Extrapola desde el último snap con su velocidad (como mucho `ms`, ver MAX_EXTRAPOLATE_MS).
export function extrapolateKart(k: KartSnap, ms: number): KartSnap {
  const s = ms / 1000;
  return { ...k, x: k.x + k.vx * s, z: k.z + k.vz * s, y: k.airborne ? k.y + k.vy * s : k.y, heading: k.heading + k.yawRate * s };
}

export interface ClientView {
  karts: KartSnap[];
  accelLong: number[]; // m/s² longitudinal por kart (de la diferencia entre snaps)
  race: Race;
  raceTime: number;
  boxes: boolean[]; // caja i activa
  objects: ItemObject[]; // objetos de Ítem sueltos
}

// KartState mínimo para `buildKartFrame`.
export function kartStateFromSnap(k: KartSnap, accelLong: number): KartState {
  return {
    x: k.x, z: k.z, heading: k.heading, vx: k.vx, vz: k.vz, trackHint: k.hint,
    drifting: k.drifting, driftDir: 0, driftCharge: 0, driftLevel: k.driftLevel, driftSlide: k.driftSlide,
    driftLocked: false, boostTimeLeft: k.boosting ? 1 : 0, boostExtra: k.nitro ? 1 : 0, yawRate: k.yawRate, steerSmooth: k.steerSmooth,
    impact: k.impact, accelLong, offTrack: k.offTrack, spinTime: k.spinTime, spinImmune: 0,
    y: k.y, vy: k.vy, airborne: k.airborne, airTime: 0, branch: k.branch, groundY: k.y, safeBranch: 0, safeIndex: 0,
    respawnTime: k.respawnTime, respawnSpeed: 0,
    trick: k.trick, trickDone: false, rampJump: false, trickPress: 0, driftHeld: false,
    wallTurn: 0, wallHeading: 0, wallSpeed: 0, wallTouch: 0, wrongTime: 0, autoTurn: 0, stuckTime: 0, held: 0,
  };
}

export interface ClientSession {
  readonly slots: SlotInfo[];
  readonly selfIndex: number; // -1 = Espectador
  readonly pingMs: number | null;
  readonly snapCount: number;
  readonly trackId: string; // Pista de la Carrera en curso (cambia en un Torneo con varias Pistas)
  tournament(): TournamentView | null; // null en Carrera única
  onBotTakeover(cb: (slot: number) => void): void; // un Jugador se fue y un Bot tomó su kart (ya está en `slots`)
  sendInput(input: KartInput): void; // llamar cada paso de simulación; solo envía si cambia o pasan 100 ms
  loaded(): void; // la Pista de esta Carrera terminó de cargar: llamar seguido, se avisa cada 0,5 s hasta la largada
  waiting(): { slots: number[]; left: number | null } | null; // slots que el Anfitrión espera y ms hasta el límite; null: ya larga
  view(): ClientView | null; // según el reloj estimado del Anfitrión
  viewAt(hostTime: number): ClientView | null;
  dispose(): void;
}

export function createClientSession(
  transport: Transport,
  opts: { hostId: PeerId; slots: SlotInfo[]; start?: StartMsg; now?: () => number },
): ClientSession {
  const now = opts.now ?? ((): number => performance.now());
  const selfIndex = opts.slots.findIndex((s) => s.id === transport.selfId);
  let snaps: Snap[] = [];
  let offset: number | null = null; // llegada local - t del Anfitrión (suavizado)
  let epoch: number | null = null;
  let lastHostTime = -Infinity;
  let seq = 0;
  let lastSent: KartInput | null = null;
  let lastSentAt = -Infinity;
  let pingMs: number | null = null;
  let closed = false;
  // Espera de la largada (P-04), por Carrera: `started` = el Anfitrión ya dio la largada.
  let started = false;
  let loading: { slots: number[]; until: number } | null = null;
  let loadedSentAt = -Infinity;
  let trackId = opts.start?.track ?? DEFAULT_TRACK;
  const race = createRace(opts.slots.length);
  let tview: TournamentView | null =
    opts.start?.mode === 'tournament'
      ? { race: opts.start.race, total: opts.start.total, points: opts.start.points, gained: null, lastOrder: [], done: false }
      : null;

  transport.on(KINDS.snap, (data, from) => {
    if (closed || from !== opts.hostId) return;
    const s = decodeSnap(data);
    if (!s || s.karts.length !== opts.slots.length) return;
    if (epoch !== null && s.epoch < epoch) return; // snap viejo de antes de un restart
    if (epoch === null || s.epoch > epoch) {
      reset();
      epoch = s.epoch;
    }
    const last = snaps[snaps.length - 1];
    if (last && s.t <= last.t) return; // desordenado
    if (s.phase !== 'countdown' || s.countdownLeft < raceConfig.countdown) started = true; // la Carrera ya avanza
    snaps.push(s);
    if (snaps.length > MAX_SNAPS) snaps.shift();
    const o = now() - s.t;
    // Si el reloj se desvía más de ~200 ms (Anfitrión atascado), se re-sincroniza de golpe.
    offset = offset === null || Math.abs(o - offset) > 200 ? o : offset + (o - offset) * 0.1;
  });
  function reset(): void {
    snaps = [];
    offset = null;
    lastHostTime = -Infinity;
    started = false;
    loading = null;
    loadedSentAt = -Infinity;
  }
  transport.on(KINDS.loading, (data, from) => {
    if (closed || from !== opts.hostId) return;
    const m = decodeLoading(data, opts.slots.length);
    if (!m || (epoch !== null && m.epoch < epoch)) return;
    if (epoch === null || m.epoch > epoch) {
      reset();
      epoch = m.epoch;
    }
    if (m.slots.length === 0) started = true;
    loading = { slots: m.slots, until: now() + m.left };
  });
  transport.on(KINDS.restart, (data, from) => {
    if (closed || from !== opts.hostId) return;
    const e = (data as { epoch?: unknown } | null)?.epoch;
    if (typeof e !== 'number' || !Number.isSafeInteger(e)) return;
    if (epoch !== null && e < epoch) return;
    const tid = (data as { track?: unknown } | null)?.track;
    if (isTrackId(tid)) trackId = tid;
    if (tview) {
      const rd = data as { race?: unknown; points?: unknown };
      if (typeof rd.race !== 'number' || !Number.isSafeInteger(rd.race) || rd.race < 1 || rd.race > tview.total || !isPoints(rd.points, opts.slots.length)) return;
      tview = { ...tview, race: rd.race, points: rd.points, gained: null, lastOrder: [], done: false };
    }
    if (epoch === null || e > epoch) {
      reset();
      epoch = e;
    }
  });
  transport.on(KINDS.tournament, (data, from) => {
    if (closed || from !== opts.hostId || !tview) return;
    const m = decodeTournament(data, opts.slots.length);
    if (m) tview = { race: m.race, total: m.total, points: m.points, gained: m.gained, lastOrder: m.lastOrder, done: m.done };
  });
  const takeoverCbs: ((slot: number) => void)[] = [];
  transport.on(KINDS.slotBot, (data, from) => {
    if (closed || from !== opts.hostId) return;
    const i = decodeSlotBot(data, opts.slots.length);
    if (i === null || i === selfIndex || opts.slots[i].bot) return;
    opts.slots[i] = { ...opts.slots[i], id: `bot:left${i}`, bot: true };
    takeoverCbs.forEach((cb) => cb(i));
  });
  transport.on(KINDS.pong, (data, from) => {
    if (from !== opts.hostId) return;
    const t0 = (data as { t?: unknown } | null)?.t;
    if (typeof t0 === 'number') pingMs = Math.round(now() - t0);
  });
  const pingTimer = setInterval(() => {
    if (!closed) transport.send(KINDS.ping, { t: now() }, opts.hostId);
  }, PING_EVERY_MS);

  const sameInput = (a: KartInput, b: KartInput): boolean =>
    a.throttle === b.throttle && a.brake === b.brake && a.steer === b.steer && a.drift === b.drift && a.item === b.item;

  const sample = (hostTime: number): ClientView | null => {
    if (snaps.length === 0) return null;
    let i = snaps.length - 1;
    while (i > 0 && snaps[i].t > hostTime) i--;
    const a = snaps[i];
    const b = snaps[i + 1];
    let karts: KartSnap[];
    let accel: number[];
    let raceTime = a.raceTime;
    const fwd = (k: KartSnap): number => k.vx * Math.sin(k.heading) + k.vz * Math.cos(k.heading);
    if (b) {
      const u = Math.max(0, Math.min(1, (hostTime - a.t) / (b.t - a.t)));
      karts = a.karts.map((k, j) => interpolateKart(k, b.karts[j], u));
      accel = a.karts.map((k, j) => (fwd(b.karts[j]) - fwd(k)) / ((b.t - a.t) / 1000));
      raceTime = lerp(a.raceTime, b.raceTime, u);
    } else {
      // Sin snap posterior: extrapola hasta 150 ms y congela.
      const ms = Math.max(0, Math.min(MAX_EXTRAPOLATE_MS, hostTime - a.t));
      karts = a.karts.map((k) => extrapolateKart(k, ms));
      accel = a.karts.map(() => 0);
    }
    const hud = raceFromSnap(a, race);
    // Las Tuercas siguen su rumbo entre snaps (el snap lleva su velocidad); las manchas no se mueven.
    // (decodeSnap ya acota speed a [0, 200])
    const dtS = Math.max(0, Math.min(MAX_EXTRAPOLATE_MS, hostTime - a.t)) / 1000;
    const objects = a.objects.map((o) =>
      o.kind === 'bolt' ? { ...o, x: o.x + Math.sin(o.heading) * o.speed * dtS, z: o.z + Math.cos(o.heading) * o.speed * dtS } : o,
    );
    const boxes = Array.from({ length: MAX_BOXES }, (_, j) => (a.boxes & (1 << j)) !== 0);
    return { karts, accelLong: accel, race: hud, raceTime, boxes, objects };
  };

  return {
    slots: opts.slots,
    selfIndex,
    get pingMs() {
      return pingMs;
    },
    get snapCount() {
      return snaps.length;
    },
    get trackId() {
      return trackId;
    },
    tournament: () => tview,
    onBotTakeover: (cb) => void takeoverCbs.push(cb),
    sendInput(input) {
      if (closed || selfIndex < 0) return;
      const t = now();
      if (lastSent && sameInput(lastSent, input) && t - lastSentAt < INPUT_REFRESH_MS) return;
      lastSent = { ...input };
      lastSentAt = t;
      transport.send(KINDS.input, encodeInput(seq++, input), opts.hostId);
    },
    loaded() {
      if (closed || started || selfIndex < 0 || epoch === null) return;
      const t = now();
      if (t - loadedSentAt < LOAD_RESEND_MS) return;
      loadedSentAt = t;
      transport.send(KINDS.loaded, { epoch }, opts.hostId);
    },
    waiting: () => (started ? null : { slots: loading?.slots ?? [], left: loading ? Math.max(0, loading.until - now()) : null }),
    viewAt: sample,
    view() {
      if (offset === null) return null;
      lastHostTime = Math.max(lastHostTime, now() - offset - INTERP_DELAY_MS); // monótono
      return sample(lastHostTime);
    },
    dispose() {
      closed = true;
      clearInterval(pingTimer);
    },
  };
}
