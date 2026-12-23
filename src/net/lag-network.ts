// Red falsa con demora, irregularidad y pérdida, sobre un reloj falso (solo pruebas). `ordered`: como un canal confiable, donde
// un paquete perdido frena a todos los que siguen hasta que se reenvía; sin él, el perdido se pierde y los demás pasan.
import type { PeerId, Transport } from './transport';

export interface LagOptions {
  delay: number; // ms de ida
  jitter: number; // ms de más, al azar
  loss: number; // 0..1
  ordered: boolean;
}

export function createLagNetwork(opts: LagOptions, seed = 7) {
  let a = seed;
  const rnd = (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const clock = { t: 0 };
  const peers = new Map<PeerId, Map<string, (data: unknown, from: PeerId) => void>>();
  let queue: { at: number; n: number; run(): void }[] = [];
  let n = 0;
  const last = new Map<string, number>();
  return {
    clock,
    // Avanza el reloj hasta `t` y entrega lo que llegó.
    until(t: number): void {
      for (;;) {
        const next = queue.reduce<(typeof queue)[number] | null>((m, q) => (q.at <= t && (!m || q.at < m.at || (q.at === m.at && q.n < m.n)) ? q : m), null);
        if (!next) break;
        queue = queue.filter((q) => q !== next);
        clock.t = Math.max(clock.t, next.at);
        next.run();
      }
      clock.t = t;
    },
    join(id: PeerId): Transport {
      const mine = new Map<string, (data: unknown, from: PeerId) => void>();
      peers.set(id, mine);
      return {
        selfId: id,
        send(kind, data, to) {
          const text = JSON.stringify(data ?? null);
          for (const [other, handlers] of peers) {
            if (other === id || (to && other !== to)) continue;
            let at = clock.t + opts.delay + opts.jitter * rnd() ** 3; // casi siempre poca, a veces mucha
            const key = `${id}>${other}`;
            if (rnd() < opts.loss) {
              if (!opts.ordered) continue;
              at += 2 * opts.delay + 80; // se nota que falta y se vuelve a mandar
            }
            if (opts.ordered) {
              at = Math.max(at, last.get(key) ?? 0);
              last.set(key, at);
            }
            queue.push({ at, n: n++, run: () => handlers.get(kind)?.(JSON.parse(text), id) });
          }
        },
        on: (kind, cb) => void mine.set(kind, cb),
        onPeerJoin: (cb) => [...peers.keys()].filter((p) => p !== id).forEach(cb),
        onPeerLeave: () => {},
        leave: () => void peers.delete(id),
      };
    },
  };
}
