// Red falsa en memoria para los tests. La entrega es asíncrona (microtarea), como en una red real.
import type { PeerId, Transport } from './transport';

interface Peer {
  id: PeerId;
  handlers: Map<string, (data: unknown, from: PeerId) => void>;
  joinCbs: ((id: PeerId) => void)[];
  leaveCbs: ((id: PeerId) => void)[];
  seen: PeerId[]; // pares ya conectados (para el replay de onPeerJoin)
}

export interface MemoryNetwork {
  join(id: PeerId): Transport;
}

export function createMemoryNetwork(): MemoryNetwork {
  const peers = new Map<PeerId, Peer>();
  const defer = (fn: () => void): void => queueMicrotask(fn);

  return {
    join(id) {
      const me: Peer = { id, handlers: new Map(), joinCbs: [], leaveCbs: [], seen: [] };
      const others = [...peers.values()];
      peers.set(id, me);
      for (const o of others) {
        me.seen.push(o.id);
        o.seen.push(id);
        defer(() => o.joinCbs.forEach((cb) => cb(id)));
      }
      return {
        selfId: id,
        send(kind, data, to) {
          const copy = JSON.parse(JSON.stringify(data ?? null)) as unknown;
          for (const o of peers.values()) {
            if (o.id === id || (to && o.id !== to)) continue;
            defer(() => o.handlers.get(kind)?.(copy, id));
          }
        },
        on(kind, cb) {
          me.handlers.set(kind, cb);
        },
        onPeerJoin(cb) {
          me.joinCbs.push(cb);
          const known = [...me.seen];
          defer(() => known.forEach(cb));
        },
        onPeerLeave(cb) {
          me.leaveCbs.push(cb);
        },
        leave() {
          if (!peers.delete(id)) return;
          for (const o of peers.values()) {
            o.seen = o.seen.filter((p) => p !== id);
            defer(() => o.leaveCbs.forEach((cb) => cb(id)));
          }
        },
      };
    },
  };
}
