// Ronda con amigos (G-11). Cada Jugador es dueño de su pelota y de su Tarjeta, y va a su ritmo: por la red viajan un mensaje por Golpe y el avance.
// El Anfitrión (el conectado con el lugar más bajo) solo reparte lugares y larga la Ronda; si se va, sigue el próximo. Sin DOM: habla por Transport.
import { NAME_MAX, sanitizeName } from '../../net/room';
import type { PeerId, Transport } from '../../net/transport';
import { decodeFlight } from '../sim/flight';
import type { Flight } from '../sim/flight';

export const MAX_PARTY = 8;
export interface Seat { key: string; slot: number; name: string; peer: PeerId } // `key`: identidad que sobrevive a una recarga
export interface RoundInfo { id: number; course: string; length: number; seed: number }
export interface Progress {
  round: number;
  hole: number; // Hoyo en el que está
  done: number[]; // Golpes de los Hoyos terminados
  now: number; // Golpes en el Hoyo en juego
  ball: [x: number, z: number] | null; // null: ya la embocó
}
interface PartyState { epoch: number; by: string; length: number; course: string; seats: Seat[]; round: RoundInfo | null }
export interface Saved { code: string; key: string; state: PartyState | null; progress: Record<string, Progress> }
export type PartyStatus = 'connecting' | 'joined' | 'full';

export interface Party {
  readonly code: string;
  readonly status: PartyStatus;
  readonly me: Seat | null;
  readonly seats: readonly Seat[]; // por lugar
  readonly leader: Seat | null;
  readonly leads: boolean;
  readonly length: number; // Hoyos de la próxima Ronda
  readonly course: string; // Pista de la próxima Ronda; '': no se sabe (una versión anterior del juego)
  readonly round: RoundInfo | null;
  readonly alone: boolean; // no hay nadie más conectado
  online(s: Seat): boolean;
  progress(s: Seat): Progress | null; // en la Ronda en curso
  setLength(n: number): void; // solo el Anfitrión
  setCourse(id: string): void; // solo el Anfitrión
  start(course: string): void; // solo el Anfitrión
  report(p: Progress): void;
  shot(hole: number, now: number, f: Flight): void;
  onChange(cb: () => void): void;
  onShot(cb: (s: Seat, hole: number, now: number, f: Flight) => void): void;
  leave(): void;
}

const isInt = (v: unknown, min: number, max: number): v is number => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;
const isKey = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]{6,24}$/.test(v);
const MAX_HOLES = 18;
const MAX_STROKES = 999;

export function decodeProgress(v: unknown): Progress | null {
  const p = v as Partial<Record<keyof Progress, unknown>> | null;
  if (!p || typeof p !== 'object' || !isInt(p.round, 1, 1e9) || !isInt(p.hole, 0, MAX_HOLES - 1) || !isInt(p.now, 0, MAX_STROKES)) return null;
  if (!Array.isArray(p.done) || p.done.length > MAX_HOLES || !p.done.every((n) => isInt(n, 1, MAX_STROKES))) return null;
  const b = p.ball;
  if (b !== null && !(Array.isArray(b) && b.length === 2 && b.every((n) => Number.isFinite(n) && Math.abs(n) < 1e4))) return null;
  return { round: p.round, hole: p.hole, done: p.done as number[], now: p.now, ball: b as [number, number] | null };
}
function decodeState(v: unknown): PartyState | null {
  const s = v as Partial<Record<keyof PartyState, unknown>> | null;
  if (!s || typeof s !== 'object' || !isInt(s.epoch, 1, 1e9) || !isKey(s.by) || !isInt(s.length, 1, MAX_HOLES)) return null;
  if (!Array.isArray(s.seats) || s.seats.length > MAX_PARTY) return null;
  const seats: Seat[] = [];
  for (const x of s.seats as Partial<Record<keyof Seat, unknown>>[]) {
    if (!x || !isKey(x.key) || !isInt(x.slot, 0, MAX_PARTY - 1) || typeof x.peer !== 'string' || seats.some((o) => o.key === x.key || o.slot === x.slot)) return null;
    seats.push({ key: x.key, slot: x.slot, name: sanitizeName(x.name), peer: x.peer });
  }
  const r = s.round as Partial<Record<keyof RoundInfo, unknown>> | null;
  if (r !== null && !(r && isInt(r.id, 1, 1e9) && typeof r.course === 'string' && isInt(r.length, 1, MAX_HOLES) && isInt(r.seed, 0, 1e9))) return null;
  return { epoch: s.epoch, by: s.by, length: s.length, course: typeof s.course === 'string' ? s.course.slice(0, 24) : '', seats, round: r && ({ id: r.id, course: r.course, length: r.length, seed: r.seed } as RoundInfo) };
}
// ¿`a` va más adelante que `b`? El avance nunca vuelve atrás dentro de una Ronda.
function ahead(a: Progress, b: Progress | undefined): boolean {
  if (!b) return true;
  const [p, q] = [a, b].map((v) => [v.round, v.done.length, v.hole, v.now]);
  const i = p.findIndex((v, k) => v !== q[k]);
  return i >= 0 && p[i] > q[i];
}
const newKey = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join('');

export interface PartyOptions {
  code: string;
  name: string;
  anon: boolean; // no escribió su nombre: no alcanza para reclamar el lugar de otro
  host: boolean; // crea la Sala
  length: number;
  course?: string;
  saved: Saved | null; // lo que había en esta pestaña antes de recargar
  save: (s: Saved) => void;
}

export function createParty(net: Transport, o: PartyOptions): Party {
  const name = sanitizeName(o.name).slice(0, NAME_MAX);
  const back = o.saved?.code === o.code ? o.saved : null;
  let key = isKey(back?.key) ? back.key : newKey();
  let state = decodeState(back?.state ?? null);
  let full = false;
  let seated = o.host; // un estado de la red ya me dio lugar con esta conexión
  const known = new Map<string, Progress>(); // avance de cada uno, por `key`
  const peers = new Set<PeerId>();
  const hellos = new Map<PeerId, { key: string; name: string; anon: boolean }>(); // los que se presentaron
  const changed: (() => void)[] = [];
  const flew: ((s: Seat, hole: number, now: number, f: Flight) => void)[] = [];

  const mine = (): Seat | null => state?.seats.find((s) => s.key === key) ?? null;
  const here = (s: Seat): boolean => s.peer === net.selfId || peers.has(s.peer);
  const seats = (): Seat[] => [...(state?.seats ?? [])].sort((a, b) => a.slot - b.slot);
  const leader = (): Seat | null => seats().find(here) ?? null;
  const leads = (): boolean => !!state && leader()?.key === key;
  const played = (s: Seat): Progress | null => {
    const p = known.get(s.key);
    return p && state?.round?.id === p.round ? p : null;
  };
  const learn = (k: string, v: unknown): boolean => {
    const p = decodeProgress(v);
    if (!p || !ahead(p, known.get(k))) return false;
    known.set(k, p);
    return true;
  };
  const save = (): void => o.save({ code: o.code, key, state, progress: Object.fromEntries(known) });
  const emit = (): void => {
    save();
    changed.forEach((cb) => cb());
  };
  const hello = (to?: PeerId): void => net.send('gHi', { key, name, anon: o.anon, state, progress: Object.fromEntries(known) }, to);
  const share = (): void => net.send('gState', { state, progress: Object.fromEntries(known) });
  const commit = (next: Partial<PartyState>): void => {
    state = { ...state!, ...next, epoch: state!.epoch + 1, by: key };
    share();
  };

  // Se queda con el estado más nuevo; con dos iguales, todos eligen el mismo.
  function adopt(v: unknown): boolean {
    const next = decodeState(v);
    if (!next || (state && (next.epoch < state.epoch || (next.epoch === state.epoch && next.by >= state.by)))) return false;
    state = next;
    // Si el Anfitrión me reconoció por el nombre, sigo con la identidad de antes.
    const own = next.seats.find((s) => s.peer === net.selfId);
    if (own) {
      key = own.key;
      seated = true;
      return true;
    }
    // Otra pestaña con la misma identidad (duplicada) se quedó con mi lugar: pido uno nuevo, o se lo robarían sin parar.
    if (seated && next.seats.some((s) => s.key === key)) {
      const p = known.get(key);
      key = newKey();
      if (p) known.set(key, p);
    }
    seated = false;
    hello(); // me falta el lugar, o quedó con mi conexión de antes de recargar
    return true;
  }

  // El Anfitrión le da lugar a cada uno que se presentó: el suyo si ya lo tenía, o el primero libre.
  function seat(): boolean {
    if (!state || !leads()) return false;
    let list = state.seats.filter((s) => here(s) || played(s));
    let touched = false;
    for (const [peer, hi] of hellos) {
      if (!peers.has(peer) || list.some((s) => s.peer === peer)) continue;
      const old = list.find((s) => s.key === hi.key) ?? (hi.anon ? undefined : list.find((s) => !here(s) && s.name === hi.name));
      if (old) list = list.map((s) => (s === old ? { ...s, peer, name: hi.name } : s));
      else {
        const slot = Array.from({ length: MAX_PARTY }, (_, i) => i).find((i) => !list.some((s) => s.slot === i));
        if (slot === undefined) {
          net.send('gFull', null, peer);
          continue;
        }
        list = [...list, { key: hi.key, slot, name: hi.name, peer }];
      }
      touched = true;
    }
    if (!touched) return false;
    commit({ seats: list });
    return true;
  }

  // Al volver, mi lugar tiene la conexión de antes de recargar.
  for (const [k, p] of Object.entries(back?.progress ?? {})) if (isKey(k)) learn(k, p);
  if (state) {
    if (mine()) state = { ...state, seats: state.seats.map((s) => (s.key === key ? { ...s, peer: net.selfId, name } : s)) };
    else state = null;
  }
  if (!state && o.host) state = { epoch: 1, by: key, length: o.length, course: o.course ?? '', seats: [{ key, slot: 0, name, peer: net.selfId }], round: null };

  net.on('gHi', (data, from) => {
    const d = data as { key?: unknown; name?: unknown; anon?: unknown; state?: unknown; progress?: unknown } | null;
    if (!d || !isKey(d.key)) return;
    peers.add(from);
    hellos.set(from, { key: d.key, name: sanitizeName(d.name), anon: d.anon === true });
    let news = adopt(d.state);
    for (const [k, p] of Object.entries((d.progress as object | null) ?? {}).slice(0, 32)) if (isKey(k)) news = learn(k, p) || news;
    if (seat() || news) emit();
  });
  net.on('gState', (data) => {
    const d = data as { state?: unknown; progress?: unknown } | null;
    if (!d) return;
    let news = adopt(d.state);
    for (const [k, p] of Object.entries((d.progress as object | null) ?? {}).slice(0, 32)) if (isKey(k)) news = learn(k, p) || news;
    if (news) emit();
  });
  net.on('gProg', (data, from) => {
    const s = state?.seats.find((x) => x.peer === from);
    if (s && s.key !== key && learn(s.key, data)) emit();
  });
  net.on('gShot', (data, from) => {
    const d = data as { round?: unknown; hole?: unknown; now?: unknown; f?: unknown } | null;
    const s = state?.seats.find((x) => x.peer === from);
    const f = decodeFlight(d?.f);
    if (!d || !s || !f || d.round !== state?.round?.id || !isInt(d.hole, 0, MAX_HOLES - 1) || !isInt(d.now, 1, MAX_STROKES)) return;
    flew.forEach((cb) => cb(s, d.hole as number, d.now as number, f));
  });
  net.on('gFull', () => {
    if (mine()) return;
    full = true;
    emit();
  });
  net.onPeerJoin((id) => {
    peers.add(id);
    hello(id);
    emit();
  });
  net.onPeerLeave((id) => {
    peers.delete(id);
    hellos.delete(id);
    // Sin Ronda empezada, el lugar queda libre; si estaba jugando, se le guarda.
    if (state && leads()) {
      const list = state.seats.filter((s) => here(s) || played(s));
      if (list.length < state.seats.length) commit({ seats: list });
      seat(); // el que se había presentado al Anfitrión que se fue
    }
    emit();
  });
  save();

  return {
    code: o.code,
    get status() {
      return state && mine() ? 'joined' : full ? 'full' : 'connecting';
    },
    get me() {
      return mine();
    },
    get seats() {
      return seats();
    },
    get leader() {
      return leader();
    },
    get leads() {
      return leads();
    },
    get length() {
      return state?.length ?? o.length;
    },
    get course() {
      return state?.course ?? o.course ?? '';
    },
    get round() {
      return state?.round ?? null;
    },
    get alone() {
      return peers.size === 0;
    },
    online: here,
    progress: played,
    setLength(n) {
      if (!leads() || n === state!.length) return;
      commit({ length: n });
      emit();
    },
    setCourse(id) {
      if (!leads() || id === state!.course) return;
      commit({ course: id });
      emit();
    },
    start(course) {
      if (!leads()) return;
      const round: RoundInfo = { id: (state!.round?.id ?? 0) + 1, course, length: state!.length, seed: Math.floor(Math.random() * 1e6) };
      commit({ round, course, seats: state!.seats.filter(here) });
      emit();
    },
    report(p) {
      if (p.round !== state?.round?.id || !ahead(p, known.get(key))) return;
      known.set(key, p);
      net.send('gProg', p);
      emit();
    },
    shot(hole, now, f) {
      if (state?.round) net.send('gShot', { round: state.round.id, hole, now, f });
    },
    onChange: (cb) => void changed.push(cb),
    onShot: (cb) => void flew.push(cb),
    leave: () => net.leave(),
  };
}

// ---- la tabla ------------------------------------------------------------------------------------------------
export interface Row { seat: Seat; me: boolean; online: boolean; progress: Progress | null; total: number; versus: number; place: number; finished: boolean }
// Orden: contra el par de los Hoyos que cada uno terminó, como en un torneo de golf. Los que empatan comparten puesto;
// después van los que no terminaron ninguno, y al final los que se fueron a mitad de camino.
export function standings(p: Party, pars: readonly number[]): Row[] {
  const rows = p.seats.map((seat): Row => {
    const progress = p.progress(seat);
    const done = progress?.done ?? [];
    const total = done.reduce((a, v) => a + v, 0);
    return { seat, me: seat.key === p.me?.key, online: p.online(seat), progress, total, versus: total - pars.slice(0, done.length).reduce((a, v) => a + v, 0), place: 1, finished: done.length >= pars.length };
  });
  const holes = (r: Row): number => r.progress?.done.length ?? 0;
  const group = (r: Row): number => (!r.online && !r.finished ? 2 : holes(r) ? 0 : 1);
  rows.sort((a, b) => group(a) - group(b) || a.versus - b.versus || holes(b) - holes(a) || a.seat.slot - b.seat.slot);
  rows.forEach((r, i) => {
    const up = rows[i - 1];
    r.place = up && up.versus === r.versus && group(up) === group(r) ? up.place : i + 1;
  });
  return rows;
}
