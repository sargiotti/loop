// Sesión del Anfitrión (sin DOM): simula la Carrera con N karts, toma los controles de los Jugadores
// por red y difunde snapshots a 20 Hz. ADR 0002.
import { createFixedStepLoop, createSimState, restartSim, stepSim, STEP_SECONDS } from '../sim/loop';
import type { SimState } from '../sim/loop';
import { createBotState } from '../sim/bot';
import { NO_INPUT } from '../sim/kart';
import type { KartInput } from '../sim/kart';
import type { Track } from '../sim/track';
import type { PeerId, Transport } from './transport';
import { decodeInput, encodeSnap, KINDS, SNAP_HZ } from './protocol';
import type { SlotInfo, StartMsg, TournamentMsg } from './protocol';
import { createTournament, finishOrderOf, finishRace, nextRace } from '../sim/tournament';
import type { RaceMode, Tournament } from '../sim/tournament';
import { DEFAULT_TRACK, getTrack, tournamentTrackIds } from '../tracks';

const STEPS_PER_SNAP = Math.round(1 / STEP_SECONDS / SNAP_HZ); // 3

export interface HostSession {
  readonly sim: SimState;
  readonly slots: SlotInfo[];
  readonly selfIndex: number;
  readonly tournament: Tournament | null; // el Anfitrión es dueño del Torneo (null en Carrera única)
  readonly trackId: string; // Pista de la Carrera en curso
  advance(frameMs: number): void; // avanza la simulación en pasos fijos
  alpha(): number;
  begin(): void; // difunde `start` a todos
  restart(): void; // Carrera nueva (solo Anfitrión): difunde `restart`. En Torneo: la siguiente Carrera, o Torneo nuevo si terminó
  onBotTakeover(cb: (slot: number) => void): void; // un Invitado se fue y un Bot tomó su kart
  dispose(): void;
}

export function createHostSession(
  transport: Transport,
  opts: { track: Track; trackId?: string; slots: SlotInfo[]; bots?: SlotInfo[]; localInput: () => KartInput; seed?: number; mode?: RaceMode },
): HostSession {
  // Los Bots ocupan los slots que siguen a los Jugadores; su IA corre solo acá.
  const slots = [...opts.slots, ...(opts.bots ?? []).map((b) => ({ ...b, bot: true }))];
  const { localInput } = opts;
  const seed = opts.seed ?? 1;
  const sim = createSimState(opts.track, slots.length, seed, slots.map((s) => !!s.bot));
  const selfIndex = slots.findIndex((s) => s.id === transport.selfId);
  const indexOf = new Map<PeerId, number>(slots.flatMap((s, i): [PeerId, number][] => (s.bot ? [] : [[s.id, i]])));
  const lastSeq = new Map<PeerId, number>();
  const gone = new Set<PeerId>();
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
  let steps = 0; // pasos desde la parrilla
  let closed = false;
  const takeoverCbs: ((slot: number) => void)[] = [];

  transport.on(KINDS.input, (data, from) => {
    if (closed) return;
    const i = indexOf.get(from);
    const msg = decodeInput(data);
    if (i === undefined || i === selfIndex || !msg || gone.has(from)) return;
    if (msg.seq <= (lastSeq.get(from) ?? -1)) return; // viejo o repetido
    lastSeq.set(from, msg.seq);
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
    if (!closed && !indexOf.has(id)) {
      transport.send(KINDS.start, startMsg(), id);
      if (tournament?.gained) transport.send(KINDS.tournament, tournamentMsg(tournament), id);
    }
  });
  transport.onPeerLeave((id) => {
    const i = indexOf.get(id);
    if (closed || i === undefined) return;
    gone.add(id);
    lastSeq.delete(id);
    indexOf.delete(id); // no vuelve a tomar su kart
    itemLatch[i] = false;
    sim.inputs[i] = { ...NO_INPUT };
    // Bot de reemplazo: mismo kart, Ítem, Puntos y nombre; la IA corre acá con la dificultad de la Sala.
    slots[i] = { ...slots[i], id: `bot:left${i}`, bot: true };
    sim.bots[i] = createBotState(i);
    transport.send(KINDS.slotBot, { slot: i });
    takeoverCbs.forEach((cb) => cb(i));
  });

  const loop = createFixedStepLoop((dt) => {
    if (selfIndex >= 0) sim.inputs[selfIndex] = localInput();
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
    steps++;
    if (steps % STEPS_PER_SNAP === 0) {
      transport.send(KINDS.snap, encodeSnap(sim, steps * STEP_SECONDS * 1000, epoch));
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
      if (!closed) loop.advance(ms);
    },
    alpha: () => loop.alpha(),
    begin() {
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
      transport.send(KINDS.restart, tournament ? { epoch, race: tournament.raceIndex + 1, points: tournament.points, track: id } : { epoch });
    },
    onBotTakeover: (cb) => void takeoverCbs.push(cb),
    dispose() {
      closed = true;
    },
  };
}
