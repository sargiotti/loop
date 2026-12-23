// Sesión del Anfitrión (sin DOM): simula la Carrera con N karts, toma los controles de los Jugadores
// por red y difunde snapshots a 20 Hz. ADR 0002.
import { createFixedStepLoop, createSimState, restartSim, stepSim, STEP_SECONDS } from '../sim/loop';
import type { SimState } from '../sim/loop';
import { createBotState } from '../sim/bot';
import { NO_INPUT } from '../sim/kart';
import type { KartInput } from '../sim/kart';
import type { Track } from '../sim/track';
import type { PeerId, Transport } from './transport';
import { decodeInput, decodeLoaded, decodeLog, encodeMe, encodeSnap, KINDS, LOAD_LIMIT_MS, LOAD_RESEND_MS, SNAP_HZ, START_FADE_MS } from './protocol';
import type { LoadingMsg, SlotInfo, StartMsg, TimedInput, TournamentMsg } from './protocol';
import { createTournament, finishOrderOf, finishRace, nextRace } from '../sim/tournament';
import type { RaceMode, Tournament } from '../sim/tournament';
import { DEFAULT_TRACK, getTrack, tournamentTrackIds } from '../tracks';

const MAX_AHEAD = 180; // pasos: un control para más adelante que esto se descarta
const STEPS_PER_SNAP = Math.round(1 / STEP_SECONDS / SNAP_HZ); // 3

export interface HostSession {
  readonly sim: SimState;
  readonly slots: SlotInfo[];
  readonly selfIndex: number;
  readonly tournament: Tournament | null; // el Anfitrión es dueño del Torneo (null en Carrera única)
  readonly trackId: string; // Pista de la Carrera en curso
  advance(frameMs: number): void; // avanza la simulación en pasos fijos
  alpha(): number;
  loaded(): void; // el Anfitrión terminó de cargar la Pista de esta Carrera (se puede repetir)
  waiting(): { slots: number[]; left: number } | null; // slots que faltan cargar y ms hasta el límite; null: ya larga
  begin(): void; // difunde `start` a todos
  restart(): void; // Carrera nueva (solo Anfitrión): difunde `restart`. En Torneo: la siguiente Carrera, o Torneo nuevo si terminó
  onBotTakeover(cb: (slot: number) => void): void; // un Invitado se fue y un Bot tomó su kart
  dispose(): void;
}

export function createHostSession(
  transport: Transport,
  opts: { track: Track; trackId?: string; slots: SlotInfo[]; bots?: SlotInfo[]; localInput: () => KartInput; seed?: number; mode?: RaceMode; now?: () => number },
): HostSession {
  const now = opts.now ?? ((): number => performance.now());
  // Los Bots ocupan los slots que siguen a los Jugadores; su IA corre solo acá.
  const slots = [...opts.slots, ...(opts.bots ?? []).map((b) => ({ ...b, bot: true }))];
  const { localInput } = opts;
  const seed = opts.seed ?? 1;
  const sim = createSimState(opts.track, slots.length, seed, slots.map((s) => !!s.bot));
  const selfIndex = slots.findIndex((s) => s.id === transport.selfId);
  const indexOf = new Map<PeerId, number>(slots.flatMap((s, i): [PeerId, number][] => (s.bot ? [] : [[s.id, i]])));
  const lastSeq = new Map<PeerId, number>();
  const gone = new Set<PeerId>();
  const watchers = new Set<PeerId>(); // Espectadores
  // Controles que ya llegaron, cada uno con el paso en que rige. Los que llegan tarde rigen en el acto.
  const pending: TimedInput[][] = slots.map(() => []);
  const lastAt = slots.map(() => -1);
  const clearPending = (): void => slots.forEach((_, i) => ((pending[i] = []), (lastAt[i] = -1)));
  let tournament: Tournament | null = opts.mode === 'tournament' ? createTournament(slots, tournamentTrackIds) : null;
  // Pista de la Carrera en curso: la del Torneo, o la elegida en la Sala.
  const trackIdNow = (): string => (tournament ? tournament.tracks[tournament.raceIndex] : opts.trackId ?? DEFAULT_TRACK);
  const startMsg = (): StartMsg => ({
    track: trackIdNow(),
    slots,
    seed,
    mode: tournament ? 'tournament' : 'single',
    race: tournament ? tournament.raceIndex + 1 : 1,
    total: tournament ? tournament.tracks.length : 1,
    points: tournament ? tournament.points : [],
  });
  const tournamentMsg = (t: Tournament): TournamentMsg => ({
    race: t.raceIndex + 1,
    total: t.tracks.length,
    points: t.points,
    gained: t.gained ?? t.points.map(() => 0),
    lastOrder: t.lastOrder,
    done: t.done,
  });
  const itemLatch: boolean[] = slots.map(() => false); // un `item` que llegó y todavía no pasó por un paso
  let epoch = 0; // sube en cada restart
  let steps = 0; // pasos desde la parrilla, incluidos los de la espera
  let closed = false;
  const takeoverCbs: ((slot: number) => void)[] = [];

  // Espera de la largada: hasta que carguen todos los Jugadores (o LOAD_LIMIT_MS) el reloj y los snapshots siguen,
  // pero la Carrera no se simula. Todo por reloj real: el bucle recorta los frames largos.
  const missing = new Set<number>(); // slots de Jugadores que no terminaron de cargar
  let waitSince = 0;
  let releasedAt: number | null = null; // momento en que se dio la largada
  let loadingSentAt = -Infinity;
  const startWait = (): void => {
    missing.clear();
    slots.forEach((s, i) => {
      if (!s.bot) missing.add(i);
    });
    waitSince = now();
    releasedAt = null;
    loadingSentAt = -Infinity;
  };
  const markLoaded = (i: number): void => {
    if (missing.delete(i)) loadingSentAt = -Infinity; // la lista cambió: se avisa ya
  };
  const updateWait = (): void => {
    if (releasedAt !== null) return;
    const t = now();
    const left = Math.max(0, LOAD_LIMIT_MS - (t - waitSince));
    const go = missing.size === 0 || left === 0;
    if (go) releasedAt = t;
    else if (t - loadingSentAt < LOAD_RESEND_MS) return;
    loadingSentAt = t;
    const msg: LoadingMsg = { epoch, slots: go ? [] : [...missing], left: Math.round(left) };
    transport.send(KINDS.loading, msg);
  };
  startWait();

  transport.on(KINDS.loaded, (data, from) => {
    const i = indexOf.get(from);
    if (closed || i === undefined || decodeLoaded(data) !== epoch) return; // Espectador, o de una Carrera anterior
    markLoaded(i);
  });
  transport.on(KINDS.input, (data, from) => {
    if (closed) return;
    const i = indexOf.get(from);
    const msg = decodeInput(data);
    if (i === undefined || i === selfIndex || !msg || gone.has(from)) return;
    if (msg.seq <= (lastSeq.get(from) ?? -1)) return; // viejo o repetido
    lastSeq.set(from, msg.seq);
    const timed = decodeLog(data);
    if (timed) {
      if (timed.epoch !== epoch) return; // de antes de un restart
      for (const e of timed.log) {
        if (e.at <= lastAt[i] || e.at > steps + MAX_AHEAD) continue;
        lastAt[i] = e.at;
        pending[i].push(e);
      }
      return;
    }
    sim.inputs[i] = { throttle: msg.throttle, brake: msg.brake, steer: msg.steer, drift: msg.drift, item: msg.item };
    if (msg.item) itemLatch[i] = true;
  });
  transport.on(KINDS.ping, (data, from) => {
    const t0 = (data as { t?: unknown } | null)?.t;
    if (!closed && typeof t0 === 'number' && Number.isFinite(t0)) transport.send(KINDS.pong, { t: t0 }, from);
  });
  transport.onPeerJoin((id) => {
    gone.delete(id);
    lastSeq.delete(id);
    // Solo a Espectadores que llegan con la Carrera en marcha (los Jugadores ya recibieron `start`).
    if (!indexOf.has(id)) watchers.add(id);
    if (!closed && !indexOf.has(id)) {
      transport.send(KINDS.start, startMsg(), id);
      if (tournament?.gained) transport.send(KINDS.tournament, tournamentMsg(tournament), id);
    }
  });
  transport.onPeerLeave((id) => {
    watchers.delete(id);
    const i = indexOf.get(id);
    if (closed || i === undefined) return;
    gone.add(id);
    lastSeq.delete(id);
    indexOf.delete(id); // no vuelve a tomar su kart
    markLoaded(i); // la largada no lo espera
    itemLatch[i] = false;
    pending[i] = [];
    sim.inputs[i] = { ...NO_INPUT };
    // Bot de reemplazo: mismo kart, Ítem, Puntos y nombre; la IA corre acá con la dificultad de la Sala.
    slots[i] = { ...slots[i], id: `bot:left${i}`, bot: true };
    sim.bots[i] = createBotState(i);
    transport.send(KINDS.slotBot, { slot: i });
    takeoverCbs.forEach((cb) => cb(i));
  });

  const step = (dt: number): void => {
    if (selfIndex >= 0) sim.inputs[selfIndex] = localInput();
    pending.forEach((q, i) => {
      while (q.length && q[0].at <= steps) {
        const e = q.shift()!;
        sim.inputs[i] = e.input;
        if (e.input.item) itemLatch[i] = true;
      }
    });
    // El flanco de subida del Ítem no se pierde si el apretar y soltar llegan entre dos pasos.
    const real = sim.inputs.map((inp) => inp.item);
    itemLatch.forEach((l, i) => {
      if (l) sim.inputs[i] = { ...sim.inputs[i], item: true };
      itemLatch[i] = false;
    });
    stepSim(sim, dt);
    if (tournament && !tournament.gained && sim.race.phase === 'finished') {
      finishRace(tournament, finishOrderOf(sim.race));
      transport.send(KINDS.tournament, tournamentMsg(tournament));
    }
    sim.inputs.forEach((inp, i) => {
      if (inp.item !== real[i]) sim.inputs[i] = { ...inp, item: real[i] };
    });
  };
  let holding = true; // la Carrera no avanza: espera a que carguen, o termina el fundido
  const loop = createFixedStepLoop((dt) => {
    if (!holding) step(dt);
    steps++;
    if (steps % STEPS_PER_SNAP === 0) {
      const snap = encodeSnap(sim, steps * STEP_SECONDS * 1000, epoch) as object;
      // A cada Jugador, además, el estado completo de su kart.
      for (const [id, i] of indexOf) if (i !== selfIndex) transport.send(KINDS.snap, { ...snap, me: encodeMe(sim.karts[i], sim.kartItems[i]) }, id);
      for (const id of watchers) transport.send(KINDS.snap, snap, id);
    }
  });

  return {
    sim,
    slots,
    selfIndex,
    get tournament() {
      return tournament;
    },
    get trackId() {
      return trackIdNow();
    },
    advance: (ms) => {
      if (closed) return;
      updateWait();
      holding = releasedAt === null || now() - releasedAt < START_FADE_MS;
      loop.advance(ms);
    },
    alpha: () => loop.alpha(),
    loaded: () => markLoaded(selfIndex),
    waiting: () => (releasedAt === null ? { slots: [...missing], left: Math.max(0, LOAD_LIMIT_MS - (now() - waitSince)) } : null),
    begin() {
      startWait();
      transport.send(KINDS.start, startMsg());
    },
    restart() {
      if (tournament) {
        if (tournament.done) tournament = createTournament(slots, tournamentTrackIds);
        else if (tournament.gained) nextRace(tournament);
        else return; // la Carrera en curso todavía no cerró
      }
      const id = trackIdNow();
      restartSim(sim, tournament?.grid, tournament ? getTrack(id) : undefined);
      steps = 0;
      epoch++;
      clearPending();
      startWait();
      transport.send(KINDS.restart, tournament ? { epoch, race: tournament.raceIndex + 1, points: tournament.points, track: id } : { epoch });
    },
    onBotTakeover: (cb) => void takeoverCbs.push(cb),
    dispose() {
      closed = true;
    },
  };
}
