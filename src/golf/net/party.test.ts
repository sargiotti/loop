import { describe, expect, it } from 'vitest';
import { createMemoryNetwork } from '../../net/memory-transport';
import { buildHole } from '../sim/hole';
import { ISLA_HOLES } from '../sim/holes';
import { DT } from '../sim/ball';
import { judge } from '../sim/swing';
import { advance, startHole, strike, suggest } from '../sim/round';
import { createScout, decodeFlight, flightAt, flightTime } from '../sim/flight';
import type { Flight } from '../sim/flight';
import { createParty, standings } from './party';
import type { Party, PartyOptions, Saved } from './party';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await new Promise<void>((r) => setTimeout(r, 0));
};
function setup() {
  const net = createMemoryNetwork();
  const saves = new Map<string, Saved>();
  const enter = (peer: string, more: Partial<PartyOptions> = {}): Party =>
    createParty(net.join(peer), { code: 'ABC234', name: peer, anon: false, host: false, length: 3, saved: null, save: (s) => saves.set(peer, structuredClone(s)), ...more });
  return { net, saves, enter, host: enter('ana', { host: true }) };
}
const names = (p: Party): string[] => p.seats.map((s) => `${s.slot}:${s.name}${p.online(s) ? '' : '?'}`);
const go = (p: Party, hole: number, done: number[], now = 0): void => p.report({ round: p.round!.id, hole, done, now, ball: [1, 2] });

describe('Ronda con amigos', () => {
  it('la Pista la elige el Anfitrión, todos la ven antes de empezar y la Ronda sale con esa', async () => {
    const { host, enter } = setup();
    const guest = enter('beto', { course: 'playa' });
    await settle();
    host.setCourse('canon');
    guest.setCourse('playa'); // no manda
    await settle();
    expect([host.course, guest.course]).toEqual(['canon', 'canon']);
    host.start(host.course);
    await settle();
    expect(guest.round?.course).toBe('canon');
  });
  it('reparte 8 lugares, todos ven lo mismo y el noveno no entra', async () => {
    const { host, enter } = setup();
    const all = Array.from({ length: 7 }, (_, i) => enter(`p${i}`));
    await settle();
    for (const p of all) {
      expect(p.status).toBe('joined');
      expect(names(p)).toEqual(names(host));
    }
    expect(host.seats).toHaveLength(8);
    const ninth = enter('tarde');
    await settle();
    expect(ninth.status).toBe('full');
    expect(host.seats).toHaveLength(8);
  });

  it('comparte la semilla, y cada uno avanza a su ritmo', async () => {
    const { host, enter } = setup();
    const bea = enter('bea');
    await settle();
    host.start('playa');
    await settle();
    expect(bea.round).toEqual(host.round);
    go(host, 1, [4]);
    go(bea, 0, [], 2);
    await settle();
    expect(host.progress(host.seats[1])).toMatchObject({ hole: 0, now: 2 });
    expect(bea.progress(bea.seats[0])).toMatchObject({ hole: 1, done: [4] });
    // Un avance viejo no pisa al nuevo.
    go(host, 0, [], 3);
    await settle();
    expect(bea.progress(bea.seats[0])).toMatchObject({ hole: 1 });
  });

  it('si se va el Anfitrión la Ronda sigue, y el próximo puede empezar otra', async () => {
    const { host, enter } = setup();
    const [bea, caro] = [enter('bea'), enter('caro')];
    await settle();
    host.start('playa');
    await settle();
    go(host, 0, [], 1);
    go(bea, 0, [], 1);
    go(caro, 0, [], 1);
    await settle();
    host.leave();
    await settle();
    expect(bea.leads).toBe(true);
    expect(caro.leads).toBe(false);
    expect(names(caro)).toEqual(['0:ana?', '1:bea', '2:caro']);
    go(caro, 1, [3]);
    const dani = enter('dani'); // llega con la Ronda empezada
    await settle();
    expect(dani.status).toBe('joined');
    expect(dani.round).toEqual(bea.round);
    expect(dani.progress(dani.seats[2])).toMatchObject({ done: [3] });
    bea.start('playa');
    await settle();
    expect(caro.round!.id).toBe(2);
    expect(names(caro)).toEqual(['1:bea', '2:caro', '3:dani']);
  });

  it('en la Sala, el lugar de quien se va queda libre', async () => {
    const { host, enter } = setup();
    const bea = enter('bea');
    await settle();
    bea.leave();
    await settle();
    expect(names(host)).toEqual(['0:ana']);
  });

  it.each(['bea', 'ana'])('al recargar vuelve a su lugar y a su Hoyo (%s; ana creó la Sala)', async (who) => {
    const { host, enter, saves } = setup();
    const bea = enter('bea');
    await settle();
    host.start('playa');
    await settle();
    go(host, 2, [4, 5], 1);
    go(bea, 1, [3], 2);
    await settle();
    const [left, other] = who === 'bea' ? [bea, host] : [host, bea];
    const before = left.progress(left.me!);
    left.leave();
    await settle();
    expect(names(other)).toContain(`${who === 'bea' ? 1 : 0}:${who}?`);
    const again = enter(`${who}2`, { name: who, saved: saves.get(who)! });
    expect(again.progress(again.me!)).toEqual(before); // antes de conectarse ya sabe dónde estaba
    await settle();
    for (const p of [again, other]) expect(names(p)).toEqual(['0:ana', '1:bea']);
    expect(other.progress(other.seats.find((s) => s.name === who)!)).toEqual(before);
    expect(again.leads).toBe(who === 'ana');
  });

  it('si cerró la pestaña, recupera el lugar por el nombre', async () => {
    const { host, enter } = setup();
    const bea = enter('bea');
    await settle();
    host.start('playa');
    await settle();
    go(bea, 1, [3], 2);
    await settle();
    bea.leave();
    await settle();
    const anon = enter('x', { name: 'bea', anon: true });
    const again = enter('y', { name: 'bea' });
    await settle();
    expect(again.progress(again.me!)).toMatchObject({ hole: 1, done: [3], now: 2 });
    expect(anon.progress(anon.me!)).toBeNull();
    go(again, 1, [3], 3);
    await settle();
    expect(host.progress(host.seats[1])).toMatchObject({ now: 3 });
  });

  it('dos pestañas con la misma identidad terminan en dos lugares', async () => {
    const { host, enter, saves } = setup();
    const bea = enter('bea');
    await settle();
    const twin = enter('gemela', { name: 'bea', saved: saves.get('bea')! });
    await settle();
    expect(host.seats).toHaveLength(3);
    expect(new Set([bea.me!.slot, twin.me!.slot]).size).toBe(2);
  });

  it('no se cae con basura de la red', async () => {
    const { net, host } = setup();
    const bad = net.join('malo');
    for (const kind of ['gHi', 'gState', 'gProg', 'gShot']) for (const v of [null, 5, 'x', [], {}, { key: 'abcdef', state: { epoch: 'x' }, progress: { abcdef: 1 } }, { state: { epoch: 99, by: 'abcdef', length: 3, seats: [null], round: null } }]) bad.send(kind, v);
    await settle();
    expect(host.me?.name).toBe('ana');
  });

  it('la tabla ordena contra el par de lo jugado y empata puestos', async () => {
    const { host, enter } = setup();
    const others = [enter('bea'), enter('caro'), enter('dani')];
    await settle();
    host.start('playa');
    await settle();
    go(host, 1, [5], 0);
    go(others[0], 2, [3, 4], 0);
    go(others[1], 1, [3], 0);
    await settle();
    const rows = standings(host, [4, 4, 3]);
    expect(rows.map((r) => [r.seat.name, r.place, r.versus])).toEqual([['bea', 1, -1], ['caro', 1, -1], ['ana', 3, 1], ['dani', 4, 0]]);
  });
});

describe('recorrido de un Golpe', () => {
  it('termina justo donde queda la pelota de quien pegó', () => {
    for (const def of [ISLA_HOLES[0], ISLA_HOLES[5]]) {
      const s = startHole(buildHole(def), 5);
      const a = suggest(s);
      strike(s, { ...a, power: 0.95, top: 0.3, side: 0.2, impact: judge(0.05, { white: 1, left: 1, right: 1 }) });
      const scout = createScout(s);
      let f: Flight | null = null;
      while (!f) f = scout(200);
      let t = 0;
      while (advance(s, DT, () => {})) t += DT;
      const at = { x: 0, y: 0, z: 0 };
      flightAt(f, flightTime(f), at);
      expect(Math.hypot(at.x - s.ball.x, at.z - s.ball.z)).toBeLessThan(0.02);
      expect(flightTime(f)).toBeCloseTo(t, 0);
      expect(decodeFlight(JSON.parse(JSON.stringify(f)))).toEqual(f);
      expect(JSON.stringify(f).length).toBeLessThan(4000);
    }
  });
});
