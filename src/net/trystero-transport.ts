// Único archivo que importa Trystero (ADR 0002).
import { joinRoom } from 'trystero';
import type { JsonValue, MessageAction, TurnServerConfig } from 'trystero';
import type { PeerId, Transport } from './transport';

const APP_ID = 'loop-kart-game';

// Servidores TURN (relevo) del Worker de Cloudflare: /api/turn. En GitHub Pages o en desarrollo no
// existe y se conecta solo directo (STUN), como antes.
async function fetchTurn(): Promise<TurnServerConfig[] | undefined> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    const res = await fetch(`${import.meta.env.BASE_URL}api/turn`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.status !== 200) return undefined;
    const data = (await res.json()) as { iceServers?: unknown };
    if (!Array.isArray(data.iceServers)) return undefined;
    const servers = data.iceServers.filter(
      (s): s is TurnServerConfig => !!s && typeof s === 'object' && 'urls' in s,
    );
    return servers.length ? servers : undefined;
  } catch {
    return undefined;
  }
}

// El código de la Sala es el nombre de la sala y también la contraseña.
export async function createTrysteroTransport(code: string): Promise<Transport> {
  const turnConfig = await fetchTurn();
  // identity: 'none' permite probar con dos pestañas del mismo navegador.
  const room = joinRoom({ appId: APP_ID, password: code, identity: 'none', turnConfig }, code);
  const self = await room.getSelf();

  // Depuración: `?lag=125,60` demora lo que llega (ms fijos, ms de más al azar), en orden como el canal real.
  const [delay, jitter] = import.meta.env.DEV ? (new URLSearchParams(location.search).get('lag') ?? '').split(',').map(Number) : [];
  let lastAt = 0;
  const later = (fn: () => void): void => {
    if (!delay) return fn();
    lastAt = Math.max(lastAt, performance.now() + delay + (jitter || 0) * Math.random() ** 3);
    setTimeout(fn, lastAt - performance.now());
  };

  type Action = MessageAction<JsonValue>;
  const actions = new Map<string, Action>();
  const action = (kind: string): Action => {
    let a = actions.get(kind);
    if (!a) {
      a = room.makeAction<JsonValue>(kind);
      actions.set(kind, a);
    }
    return a;
  };

  return {
    selfId: self.peerId,
    send(kind, data, to) {
      action(kind)
        .send(data as JsonValue, to ? { target: to } : undefined)
        .catch(() => {});
    },
    on(kind, cb) {
      action(kind).onMessage((data, ctx) => later(() => cb(data, ctx.peerId)));
    },
    onPeerJoin(cb) {
      room.onPeerJoin((c) => cb(c.peerId as PeerId), { replay: true });
    },
    onPeerLeave(cb) {
      room.onPeerLeave((c) => cb(c.peerId as PeerId));
    },
    leave() {
      void room.leave();
    },
  };
}
