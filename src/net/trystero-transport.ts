// Único archivo que importa Trystero (ADR 0002).
import { joinRoom } from 'trystero';
import type { JsonValue, MessageAction } from 'trystero';
import type { PeerId, Transport } from './transport';

const APP_ID = 'loop-kart-game';

// El código de la Sala es el nombre de la sala y también la contraseña.
export async function createTrysteroTransport(code: string): Promise<Transport> {
  // identity: 'none' permite probar con dos pestañas del mismo navegador.
  const room = joinRoom({ appId: APP_ID, password: code, identity: 'none' }, code);
  const self = await room.getSelf();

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
      action(kind).onMessage((data, ctx) => cb(data, ctx.peerId));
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
