import { describe, expect, it } from 'vitest';
import { getTrack, tournamentTrackIds } from '../tracks';
import { NO_INPUT } from '../sim/kart';
import { createSimState } from '../sim/loop';
import { createMemoryNetwork } from './memory-transport';
import { createHostSession } from './host-session';
import { createClientSession, kartStateFromSnap } from './client-session';
import { decodeSnap, decodeStart, encodeSnap } from './protocol';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const nave = getTrack('nave-quemada');

describe('Pista 3D en red', () => {
  it('el snap lleva y, vy, rama, índice y aire, y el cliente los recupera', () => {
    const sim = createSimState(nave, 1);
    Object.assign(sim.karts[0], { y: 4.14, vy: -3.25, branch: 1, trackHint: 77, airborne: true, respawnTime: 1.5 });
    const snap = decodeSnap(JSON.parse(JSON.stringify(encodeSnap(sim, 100, 0))))!;
    expect(snap.karts[0]).toMatchObject({ y: 4.14, vy: -3.25, branch: 1, hint: 77, airborne: true, respawnTime: 1.5 });
    const ks = kartStateFromSnap(snap.karts[0], 0);
    expect(ks).toMatchObject({ y: 4.14, branch: 1, trackHint: 77, airborne: true });
  });

  it('se valida lo que llega: rama, índice y alturas fuera de rango se acotan; un snap viejo sin 3D vale 0', () => {
    const sim = createSimState(nave, 1);
    const raw = JSON.parse(JSON.stringify(encodeSnap(sim, 100, 0))) as { karts: number[][] };
    const k = raw.karts[0];
    k[17] = 1e9;
    k[19] = 99;
    k[20] = 1e9;
    k[22] = -5;
    expect(decodeSnap(raw)!.karts[0]).toMatchObject({ y: 200, branch: 7, hint: 4000, respawnTime: 0 });
    k[19] = 1.5; // no entero: se descarta
    expect(decodeSnap(raw)!.karts[0].branch).toBe(0);
    raw.karts[0] = k.slice(0, 17);
    expect(decodeSnap(raw)!.karts[0]).toMatchObject({ y: 0, branch: 0, airborne: false });
  });

  it('el start trae la Pista y se valida; una desconocida vuelve a la de prueba', () => {
    const slots = [{ id: 'a', name: 'A' }];
    expect(decodeStart({ slots, seed: 1, track: 'nave-quemada' })!.track).toBe('nave-quemada');
    expect(decodeStart({ slots, seed: 1, track: '../../etc' })!.track).toBe('test-loop');
    expect(decodeStart({ slots, seed: 1 })!.track).toBe('test-loop');
  });

  it('un Torneo cambia de Pista entre Carreras y el Invitado se entera por el restart', async () => {
    const net = createMemoryNetwork();
    const ht = net.join('host');
    const gt = net.join('guest');
    const slots = [{ id: 'host', name: 'H' }, { id: 'guest', name: 'G' }];
    const host = createHostSession(ht, { track: getTrack(tournamentTrackIds[0]), slots, localInput: () => NO_INPUT, mode: 'tournament' });
    const guest = createClientSession(gt, { hostId: 'host', slots, start: { slots, seed: 1, mode: 'tournament', race: 1, total: 4, points: [0, 0], track: host.trackId } });
    expect(host.trackId).toBe(tournamentTrackIds[0]);
    expect(guest.trackId).toBe(tournamentTrackIds[0]);
    host.tournament!.gained = [0, 0];
    host.sim.race.phase = 'finished';
    host.restart();
    await tick();
    expect(host.trackId).toBe(tournamentTrackIds[1]);
    expect(host.sim.track).toBe(getTrack(tournamentTrackIds[1]));
    expect(guest.trackId).toBe(tournamentTrackIds[1]);
  });

  it('el Anfitrión de Carrera única arranca en la Pista elegida', () => {
    const net = createMemoryNetwork();
    const host = createHostSession(net.join('host'), { track: nave, trackId: 'nave-quemada', slots: [{ id: 'host', name: 'H' }], localInput: () => NO_INPUT });
    expect(host.trackId).toBe('nave-quemada');
    expect(host.sim.track.branches).toHaveLength(3);
  });
});
