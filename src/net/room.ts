// Sala (sin DOM): el Anfitrión es la autoridad del roster. Habla solo por Transport.
import type { PeerId, Transport } from './transport';
import { isCharacter } from '../characters';
import type { CharacterId } from '../characters';

export const MAX_PLAYERS = 8;
const MAX_SPECTATORS = 8;
export const NAME_MAX = 16;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 símbolos, sin 0/O/1/I

export type Phase = 'lobby' | 'racing';
export interface Player {
  id: PeerId;
  name: string;
  slot: number; // 0-7; -1 = Espectador
  character?: CharacterId; // sin elegir (o versión vieja): se reparte uno libre
}
export interface RoomState {
  code: string;
  hostId: PeerId;
  players: Player[];
  phase: Phase;
}
export type RoomStatus = 'connecting' | 'joined' | 'full' | 'closed';

export function generateRoomCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export function isValidRoomCode(code: string): boolean {
  return code.length === 6 && [...code].every((c) => CODE_ALPHABET.includes(c));
}

export function inviteLink(base: string, code: string): string {
  const u = new URL(base);
  u.search = '';
  u.hash = '';
  u.searchParams.set('room', code);
  return u.toString();
}

// 1-16 caracteres, recortado, sin caracteres de control ni < >. Se renderiza siempre con textContent.
export function sanitizeName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw : '';
  const clean = s.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, NAME_MAX).trim();
  return clean || 'Player';
}

export interface Room {
  readonly selfId: PeerId;
  readonly isHost: boolean;
  readonly status: RoomStatus;
  readonly state: RoomState | null; // null hasta que llega el primer roster (Invitado)
  readonly me: Player | null;
  onChange(cb: () => void): void; // roster o status cambiaron
  setCharacter(id: CharacterId): void;
  startRace(): void; // solo Anfitrión: phase = racing
  endRace(): void; // solo Anfitrión: vuelve al lobby; los Espectadores toman slots libres
  leave(): void;
}

export function createRoom(
  transport: Transport,
  opts: { code: string; name: string; host: boolean; character?: CharacterId },
): Room {
  const name = sanitizeName(opts.name);
  let character = opts.character;
  const isHost = opts.host;
  let status: RoomStatus = isHost ? 'joined' : 'connecting';
  let state: RoomState | null = isHost
    ? {
        code: opts.code,
        hostId: transport.selfId,
        players: [{ id: transport.selfId, name, slot: 0, character }],
        phase: 'lobby',
      }
    : null;
  const listeners: (() => void)[] = [];
  const emit = (): void => listeners.forEach((cb) => cb());

  const broadcastRoster = (): void => {
    if (state) transport.send('roster', state);
  };
  const freeSlot = (): number => {
    const used = new Set(state!.players.map((p) => p.slot));
    for (let s = 0; s < MAX_PLAYERS; s++) if (!used.has(s)) return s;
    return -1;
  };
  const sayHello = (to?: PeerId): void => transport.send('hello', { name, character }, to);

  transport.on('hello', (data, from) => {
    if (!isHost || !state) return;
    const pname = sanitizeName((data as { name?: unknown } | null)?.name);
    const raw = (data as { character?: unknown } | null)?.character;
    const pchar = isCharacter(raw) ? raw : undefined;
    const existing = state.players.find((p) => p.id === from);
    if (existing) {
      existing.name = pname;
      existing.character = pchar;
    } else {
      let slot = -1;
      if (state.phase === 'lobby') {
        slot = freeSlot();
        if (slot < 0) {
          transport.send('full', null, from);
          return;
        }
      } else if (state.players.filter((p) => p.slot < 0).length >= MAX_SPECTATORS) {
        transport.send('full', null, from);
        return;
      }
      state.players.push({ id: from, name: pname, slot, character: pchar });
    }
    broadcastRoster();
    emit();
  });

  transport.on('roster', (data, from) => {
    if (isHost) return;
    const s = data as RoomState;
    if (!s || s.hostId !== from || status === 'closed' || status === 'full') return;
    state = s;
    status = 'joined';
    emit();
  });

  transport.on('full', () => {
    if (isHost || status !== 'connecting') return;
    status = 'full';
    emit();
  });

  transport.onPeerJoin((id) => {
    if (!isHost) sayHello(id);
  });

  transport.onPeerLeave((id) => {
    if (isHost) {
      if (!state) return;
      const n = state.players.length;
      state.players = state.players.filter((p) => p.id !== id);
      if (state.players.length !== n) {
        broadcastRoster();
        emit();
      }
    } else if (state && id === state.hostId && status === 'joined') {
      status = 'closed';
      emit();
    }
  });

  return {
    selfId: transport.selfId,
    isHost,
    get status() {
      return status;
    },
    get state() {
      return state;
    },
    get me() {
      return state?.players.find((p) => p.id === transport.selfId) ?? null;
    },
    onChange(cb) {
      listeners.push(cb);
    },
    setCharacter(id) {
      character = id;
      if (!isHost) {
        if (state) sayHello(state.hostId); // el Anfitrión actualiza el roster y lo difunde
        return;
      }
      const me = state?.players.find((p) => p.id === transport.selfId);
      if (me) me.character = id;
      broadcastRoster();
      emit();
    },
    startRace() {
      if (!isHost || !state) return;
      state.phase = 'racing';
      broadcastRoster();
      emit();
    },
    endRace() {
      if (!isHost || !state) return;
      state.phase = 'lobby';
      for (const p of state.players) if (p.slot < 0) p.slot = freeSlot();
      broadcastRoster();
      emit();
    },
    leave() {
      status = 'closed';
      transport.leave();
    },
  };
}
