import { describe, expect, it } from 'vitest';
import testLoop from '../tracks/test-loop.json';
import { buildTrack } from '../sim/track';
import { NO_INPUT } from '../sim/kart';
import { createMemoryNetwork } from './memory-transport';
import { createHostSession } from './host-session';
import { createClientSession, interpolateKart, lerpAngle } from './client-session';
import { decodeSlotBot, decodeSnap, decodeStart, encodeSnap } from './protocol';
import type { KartSnap } from './protocol';
import { createSimState } from '../sim/loop';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const track = buildTrack(testLoop);
const GO = { throttle: 1 as const, brake: 0 as const, steer: 0, drift: false, item: false };

function setup() {
  const net = createMemoryNetwork();
  const ht = net.join('host');
  const gt = net.join('guest');
  const slots = [
    { id: 'host', name: 'H' },
    { id: 'guest', name: 'G' },
  ];
  const host = createHostSession(ht, { track, slots, localInput: () => NO_INPUT });
  const guest = createClientSession(gt, { hostId: 'host', slots });
  return { host, guest };
}

describe('Carrera en red', () => {
  it('el input de acelerar del invitado mueve su kart en la simulación del Anfitrión', async () => {
    const { host, guest } = setup();
    guest.sendInput(GO);
    await tick();
    for (let i = 0; i < 20; i++) host.advance(200); // cuenta regresiva y un rato de carrera
    const k = host.sim.karts[1];
    expect(Math.hypot(k.vx, k.vz)).toBeGreaterThan(1);
    expect(Math.hypot(host.sim.karts[0].vx, host.sim.karts[0].vz)).toBeLessThan(0.01);
  });

  it('los snaps llegan al invitado y la vista usa su slot', async () => {
    const { host, guest } = setup();
    guest.sendInput(GO);
    await tick();
    for (let i = 0; i < 40; i++) host.advance(100);
    await tick();
    expect(guest.snapCount).toBeGreaterThan(5);
    expect(guest.selfIndex).toBe(1);
    const view = guest.viewAt(4000)!;
    expect(view.karts).toHaveLength(2);
  });

  it('interpola la posición y el rumbo por el camino corto', () => {
    const base: KartSnap = {
      x: 0, z: 0, heading: 0, vx: 0, vz: 0, steerSmooth: 0, driftSlide: 0, drifting: false,
      driftLevel: 0, boosting: false, yawRate: 0, impact: 0, offTrack: false, nitro: false, item: null, itemRoll: 0, spinTime: 0,
      y: 0, vy: 0, branch: 0, hint: 0, airborne: false, respawnTime: 0,
    };
    const deg = Math.PI / 180;
    const a = { ...base, x: 0, heading: 350 * deg };
    const b = { ...base, x: 10, heading: 10 * deg };
    const m = interpolateKart(a, b, 0.5);
    expect(m.x).toBeCloseTo(5);
    expect(Math.cos(m.heading)).toBeCloseTo(1);
    expect(Math.sin(m.heading)).toBeCloseTo(0);
    expect(lerpAngle(350 * deg, 10 * deg, 0.25)).toBeCloseTo(355 * deg);
  });

  it('snap: codifica y decodifica sin perder los campos', () => {
    const sim = createSimState(track, 2);
    sim.karts[1].x = 1.23456;
    const back = decodeSnap(JSON.parse(JSON.stringify(encodeSnap(sim, 50))))!;
    expect(back.karts[1].x).toBe(1.235);
    expect(back.phase).toBe('countdown');
    expect(back.racers).toHaveLength(2);
    expect(decodeSnap({ t: 1 })).toBeNull();
  });

  it('snap: lleva cajas apagadas, Ítem y ruleta de cada kart', () => {
    const sim = createSimState(track, 2);
    sim.boxes[3].cooldown = 2;
    sim.kartItems[1].item = 'nitro';
    sim.kartItems[0].roll = 0.5;
    const back = decodeSnap(JSON.parse(JSON.stringify(encodeSnap(sim, 50))))!;
    expect(back.boxes & (1 << 3)).toBe(0);
    expect(back.boxes & (1 << 4)).not.toBe(0);
    expect(back.karts[1].item).toBe('nitro');
    expect(back.karts[0].itemRoll).toBe(0.5);
    expect(back.objects).toEqual([]);
  });

  it('snap: lleva Tuercas, manchas y el Trompo de cada kart', () => {
    const sim = createSimState(track, 2);
    sim.karts[1].spinTime = 0.7;
    sim.objects.push({ kind: 'bolt', x: 1, z: 2, heading: 0.5, owner: 0, life: 7, speed: 50, bounces: 0, id: 1 });
    sim.objects.push({ kind: 'oil', x: 3, z: 4, heading: 0, owner: 1, life: 19, speed: 0, bounces: 0, id: 1 });
    const back = decodeSnap(JSON.parse(JSON.stringify(encodeSnap(sim, 50))))!;
    expect(back.karts[1].spinTime).toBe(0.7);
    expect(back.objects.map((o) => [o.kind, o.x, o.z, o.speed])).toEqual([['bolt', 1, 2, 50], ['oil', 3, 4, 0]]);
    expect(decodeSnap({ ...(encodeSnap(sim, 50) as object), karts: [[1], [2]] })).toBeNull();
  });

  it('un snap viejo que llega después del restart se ignora', async () => {
    const net = createMemoryNetwork();
    const ht = net.join('host');
    const gt = net.join('guest');
    const slots = [{ id: 'host', name: 'H' }, { id: 'guest', name: 'G' }];
    const guest = createClientSession(gt, { hostId: 'host', slots });
    const sim = createSimState(track, 2);
    ht.send('snap', encodeSnap(sim, 100, 0));
    await tick();
    ht.send('restart', { epoch: 1 });
    await tick();
    expect(guest.snapCount).toBe(0);
    ht.send('snap', encodeSnap(sim, 150, 0)); // viejo, llega tarde
    await tick();
    expect(guest.snapCount).toBe(0);
    ht.send('snap', encodeSnap(sim, 50, 1));
    await tick();
    expect(guest.snapCount).toBe(1);
  });

  it('restart deja a todos en cuenta regresiva con los karts en la parrilla', async () => {
    const { host, guest } = setup();
    guest.sendInput(GO);
    await tick();
    host.advance(250);
    for (let i = 0; i < 30; i++) host.advance(200);
    await tick();
    expect(host.sim.race.phase).toBe('racing');
    const start = createSimState(track, 2).karts.map((k) => [k.x, k.z]);
    host.restart();
    await tick();
    expect(guest.view()).toBeNull(); // snaps viejos descartados, esperando nuevos
    host.advance(100);
    expect(host.sim.race.phase).toBe('countdown');
    expect(host.sim.karts.map((k) => [k.x, k.z])).not.toEqual([]);
    const moved = host.sim.karts.map((k) => [k.x, k.z]);
    expect(moved).toEqual(start);
    for (let i = 0; i < 3; i++) host.advance(50);
    await tick();
    expect(guest.viewAt(1e9)!.race.phase).toBe('countdown');
  });

  it('el Anfitrión suma Bots a los slots y el start los nombra', () => {
    const net = createMemoryNetwork();
    const ht = net.join('host');
    const host = createHostSession(ht, { track, slots: [{ id: 'host', name: 'H' }], bots: [{ id: 'bot:0', name: 'Rivet' }], localInput: () => NO_INPUT });
    expect(host.sim.karts).toHaveLength(2);
    expect(host.sim.bots.map((b) => !!b)).toEqual([false, true]);
    const msg = decodeStart(JSON.parse(JSON.stringify({ slots: host.slots, seed: 1 })));
    expect(msg!.slots[1]).toEqual({ id: 'bot:0', name: 'Rivet', bot: true });
    for (let i = 0; i < 100; i++) host.advance(100);
    expect(Math.hypot(host.sim.karts[1].vx, host.sim.karts[1].vz)).toBeGreaterThan(5);
  });

  it('un Invitado que se va a mitad de Carrera deja un Bot que sigue corriendo y suma Puntos', async () => {
    const net = createMemoryNetwork();
    const ht = net.join('host');
    const gt = net.join('guest');
    const slots = [{ id: 'host', name: 'H' }, { id: 'guest', name: 'G' }];
    const host = createHostSession(ht, { track, slots, localInput: () => NO_INPUT, mode: 'tournament' });
    const other = net.join('spec');
    const watcher = createClientSession(other, { hostId: 'host', slots: [{ id: 'host', name: 'H' }, { id: 'guest', name: 'G' }] });
    const got: number[] = [];
    watcher.onBotTakeover((i) => got.push(i));
    createClientSession(gt, { hostId: 'host', slots });
    for (let i = 0; i < 30; i++) host.advance(200); // cuenta y arranque
    const before = host.sim.race.racers[1].progress;
    gt.leave();
    await tick();
    expect(host.slots[1]).toMatchObject({ name: 'G', bot: true });
    expect(host.sim.bots[1]).not.toBeNull();
    expect(got).toEqual([1]);
    expect(watcher.slots[1].bot).toBe(true);
    for (let i = 0; i < 3000 && host.sim.race.phase !== 'finished'; i++) host.advance(200);
    expect(host.sim.race.racers[1].progress).toBeGreaterThan(before);
    expect(host.sim.race.racers[1].finished).toBe(true);
    expect(host.tournament!.gained).not.toBeNull();
    expect(host.tournament!.points[1]).toBeGreaterThan(0);
  });

  it('slotBot con un slot inválido se rechaza', () => {
    expect(decodeSlotBot({ slot: 1 }, 2)).toBe(1);
    for (const bad of [{ slot: 2 }, { slot: -1 }, { slot: 0.5 }, { slot: '1' }, {}, null]) expect(decodeSlotBot(bad, 2)).toBeNull();
  });
});
