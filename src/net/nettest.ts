// Prueba manual de red real sin UI ni WebGL: `?nettest=host&room=ABC234` y `?nettest=guest&room=ABC234`
// en dos navegadores. Loguea `NETTEST ...` por consola.
import testLoop from '../tracks/test-loop.json';
import { buildTrack } from '../sim/track';
import { createRoom } from './room';
import { createHostSession } from './host-session';
import { createClientSession } from './client-session';
import { decodeStart, KINDS } from './protocol';

const log = (...a: unknown[]): void => console.log('NETTEST', ...a);
const GO = { throttle: 1 as const, brake: 0 as const, steer: 0, drift: false, item: false };

export async function runNetTest(params: URLSearchParams): Promise<void> {
  const code = (params.get('room') ?? 'ABC234').toUpperCase();
  const isHost = params.get('nettest') === 'host';
  const { createTrysteroTransport } = await import('./trystero-transport');
  const transport = await createTrysteroTransport(code);
  const room = createRoom(transport, { code, name: isHost ? 'Host' : 'Guest', host: isHost });
  log(isHost ? 'host' : 'guest', 'self', transport.selfId);
  const track = buildTrack(testLoop);

  if (isHost) {
    room.onChange(() => {
      const st = room.state!;
      log('roster', st.players.map((p) => `${p.name}:${p.slot}`).join(','));
      if (st.players.length >= 2 && st.phase === 'lobby') {
        room.startRace();
        const slots = st.players.map((p) => ({ id: p.id, name: p.name }));
        const session = createHostSession(transport, { track, slots, localInput: () => GO });
        session.begin();
        session.loaded(); // sin escena: no hay nada que cargar
        log('race started');
        let last = performance.now();
        setInterval(() => {
          const now = performance.now();
          session.advance(now - last);
          last = now;
        }, 16);
        setInterval(() => {
          const s = session.sim;
          log('host', s.race.phase, s.karts.map((k) => `${k.x.toFixed(1)},${k.z.toFixed(1)}`).join(' | '));
        }, 1000);
      }
    });
  } else {
    transport.on(KINDS.start, (data, from) => {
      const msg = decodeStart(data);
      if (!msg) return;
      log('start received from', from, msg.slots.length, 'slots');
      const session = createClientSession(transport, { hostId: from, slots: msg.slots, start: msg, track: () => track });
      setInterval(() => {
        session.loaded();
        session.advance(16, () => GO);
      }, 16);
      setInterval(() => {
        const v = session.view();
        log(
          'guest self', session.selfIndex, 'snaps', session.snapCount, 'ping', session.pingMs,
          v ? `${v.race.phase} ${v.karts.map((k) => `${k.x.toFixed(1)},${k.z.toFixed(1)}`).join(' | ')}` : 'no view',
        );
      }, 1000);
    });
  }
}
