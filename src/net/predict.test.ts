// N-01: cómo ve la Carrera un Invitado lejano, con demora e irregularidad simuladas.
import { describe, expect, it } from 'vitest';
import { getTrack } from '../tracks';
import { NO_INPUT } from '../sim/kart';
import type { KartInput } from '../sim/kart';
import { createHostSession } from './host-session';
import { createClientSession } from './client-session';
import { createLagNetwork } from './lag-network';
import type { LagOptions } from './lag-network';

const FRAME = 1000 / 60;
const GO: KartInput = { ...NO_INPUT, throttle: 1 };

function setup(o: LagOptions) {
  const net = createLagNetwork(o);
  const track = getTrack('nave-quemada');
  const now = (): number => net.clock.t;
  const slots = [{ id: 'h', name: 'H' }, { id: 'g', name: 'G' }];
  const host = createHostSession(net.join('h'), { track, slots, localInput: () => NO_INPUT, now });
  const guest = createClientSession(net.join('g'), { hostId: 'h', slots: [...slots], now, track: () => track });
  let t = 0;
  let input = NO_INPUT;
  return {
    host, guest,
    press: (i: KartInput) => (input = i),
    frame(): void {
      net.until((t += FRAME));
      host.loaded();
      host.advance(FRAME);
      guest.loaded();
      guest.advance(FRAME, () => input);
    },
  };
}
const own = (g: ReturnType<typeof setup>['guest']): { x: number; z: number; v: number } | null => {
  const f = g.frames();
  if (!f) return null;
  const a = f.prev[1];
  const b = f.karts[1];
  return { x: a.x + (b.x - a.x) * f.alpha, z: a.z + (b.z - a.z) * f.alpha, v: Math.hypot(b.vx, b.vz) };
};

describe('Invitado lejano', () => {
  it.each([
    ['parejo', { delay: 125, jitter: 10, loss: 0, ordered: true }],
    ['irregular', { delay: 125, jitter: 100, loss: 0.02, ordered: true }],
    ['pierde mensajes', { delay: 125, jitter: 60, loss: 0.05, ordered: false }],
  ])('su kart avanza parejo: ni se congela ni salta (%s)', (_, o) => {
    const s = setup(o);
    let prev: ReturnType<typeof own> = null;
    const steps: number[] = [];
    for (let i = 0; i < 60 * 14; i++) {
      s.press(s.guest.view()?.race.phase === 'racing' ? { ...GO, steer: Math.sin(i / 40) * 0.4 } : NO_INPUT);
      s.frame();
      const k = own(s.guest);
      if (k && prev && k.v > 10) steps.push(Math.hypot(k.x - prev.x, k.z - prev.z) / (k.v / 60));
      prev = k;
    }
    expect(steps.length).toBeGreaterThan(200);
    expect(Math.min(...steps)).toBeGreaterThan(0.3);
    expect(Math.max(...steps)).toBeLessThan(1.7);
  });

  it('acelera en el acto, sin esperar la ida y vuelta, y el Anfitrión termina viendo lo mismo', () => {
    const s = setup({ delay: 125, jitter: 10, loss: 0, ordered: true });
    while (s.guest.view()?.race.phase !== 'racing') s.frame();
    s.press(GO);
    for (let i = 0; i < 4; i++) s.frame();
    expect(own(s.guest)!.v).toBeGreaterThan(0.3);
    for (let i = 0; i < 90; i++) s.frame();
    s.press(NO_INPUT);
    for (let i = 0; i < 60 * 12; i++) s.frame(); // frena solo
    const h = s.host.sim.karts[1];
    const g = own(s.guest)!;
    expect(Math.hypot(h.x - g.x, h.z - g.z)).toBeLessThan(0.3);
  });

  it('otra Carrera: vuelve a la parrilla y sigue respondiendo', () => {
    const s = setup({ delay: 125, jitter: 30, loss: 0, ordered: true });
    s.press(GO);
    for (let i = 0; i < 60 * 8; i++) s.frame();
    s.host.restart();
    for (let i = 0; i < 60; i++) s.frame();
    expect(s.guest.view()!.race.phase).toBe('countdown');
    for (let i = 0; i < 60 * 8; i++) s.frame();
    expect(own(s.guest)!.v).toBeGreaterThan(10);
    expect(Math.hypot(s.host.sim.karts[1].vx, s.host.sim.karts[1].vz)).toBeGreaterThan(10);
  });
});
