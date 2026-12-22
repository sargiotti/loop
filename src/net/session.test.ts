import { describe, expect, it } from 'vitest';
import testLoop from '../tracks/test-loop.json';
import { buildTrack } from '../sim/track';
import { NO_INPUT } from '../sim/kart';
import { createMemoryNetwork } from './memory-transport';
import { createHostSession } from './host-session';
import { createClientSession, interpolateKart, lerpAngle } from './client-session';
import { decodeLoaded, decodeLoading, decodeSlotBot, decodeSnap, decodeStart, encodeSnap } from './protocol';
import type { KartSnap } from './protocol';
import type { HostSession } from './host-session';
import type { ClientSession } from './client-session';
import { createSimState } from '../sim/loop';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const track = buildTrack(testLoop);
const GO = { throttle: 1 as const, brake: 0 as const, steer: 0, drift: false, item: false };

// Reloj falso: `run` lo avanza junto con el Anfitrión.
const createClock = () => {
  const c = { t: 1000, now: () => c.t, run(host: HostSession, n: number, ms: number) {
    for (let i = 0; i < n; i++) {
      c.t += ms;
      host.advance(ms);
    }
  } };
  return c;
};
type Clock = ReturnType<typeof createClock>;

// Todos cargan la Pista: el Invitado conoce la Carrera por el primer snapshot, avisa, y termina el fundido de la largada.
async function loadAll(clock: Clock, host: HostSession, ...guests: ClientSession[]): Promise<void> {
  clock.run(host, 2, 50);
  await tick();
  host.loaded();
  guests.forEach((g) => g.loaded());
  await tick();
  host.advance(0);
  expect(host.waiting()).toBeNull();
  clock.t += 300;
}

function setup() {
  const clock = createClock();
  const net = createMemoryNetwork();
  const ht = net.join('host');
  const gt = net.join('guest');
  const slots = [
    { id: 'host', name: 'H' },
    { id: 'guest', name: 'G' },
  ];
  const host = createHostSession(ht, { track, slots, localInput: () => NO_INPUT, now: clock.now });
  const guest = createClientSession(gt, { hostId: 'host', slots, now: clock.now });
  return { clock, net, host, guest, guestTransport: gt };
}

describe('Carrera en red', () => {
  it('el input de acelerar del invitado mueve su kart en la simulación del Anfitrión', async () => {
    const { clock, host, guest } = setup();
    await loadAll(clock, host, guest);
    guest.sendInput(GO);
    await tick();
    for (let i = 0; i < 20; i++) host.advance(200); // cuenta regresiva y un rato de carrera
    const k = host.sim.karts[1];
    expect(Math.hypot(k.vx, k.vz)).toBeGreaterThan(1);
    expect(Math.hypot(host.sim.karts[0].vx, host.sim.karts[0].vz)).toBeLessThan(0.01);
  });

  it('los snaps llegan al invitado y la vista usa su slot', async () => {
    const { clock, host, guest } = setup();
    await loadAll(clock, host, guest);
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
      y: 0, vy: 0, branch: 0, hint: 0, airborne: false, respawnTime: 0, trick: 0,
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
    const { clock, host, guest } = setup();
    await loadAll(clock, host, guest);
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

  it('el Anfitrión suma Bots a los slots y el start los nombra', async () => {
    const clock = createClock();
    const net = createMemoryNetwork();
    const ht = net.join('host');
    const host = createHostSession(ht, { track, slots: [{ id: 'host', name: 'H' }], bots: [{ id: 'bot:0', name: 'Rivet' }], localInput: () => NO_INPUT, now: clock.now });
    expect(host.sim.karts).toHaveLength(2);
    expect(host.sim.bots.map((b) => !!b)).toEqual([false, true]);
    const msg = decodeStart(JSON.parse(JSON.stringify({ slots: host.slots, seed: 1 })));
    expect(msg!.slots[1]).toEqual({ id: 'bot:0', name: 'Rivet', bot: true });
    await loadAll(clock, host); // a los Bots no se los espera
    for (let i = 0; i < 100; i++) host.advance(100);
    expect(Math.hypot(host.sim.karts[1].vx, host.sim.karts[1].vz)).toBeGreaterThan(5);
  });

  it('un Invitado que se va a mitad de Carrera deja un Bot que sigue corriendo y suma Puntos', async () => {
    const clock = createClock();
    const net = createMemoryNetwork();
    const ht = net.join('host');
    const gt = net.join('guest');
    const slots = [{ id: 'host', name: 'H' }, { id: 'guest', name: 'G' }];
    const host = createHostSession(ht, { track, slots, localInput: () => NO_INPUT, mode: 'tournament', now: clock.now });
    const other = net.join('spec');
    const watcher = createClientSession(other, { hostId: 'host', slots: [{ id: 'host', name: 'H' }, { id: 'guest', name: 'G' }] });
    const got: number[] = [];
    watcher.onBotTakeover((i) => got.push(i));
    const guest = createClientSession(gt, { hostId: 'host', slots });
    await loadAll(clock, host, guest); // el Espectador no avisa y no se lo espera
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

  it('espera: no larga hasta que cargan todos, y el Invitado recibe snapshots con los karts quietos', async () => {
    const { clock, host, guest } = setup();
    const grid = host.sim.karts.map((k) => [k.x, k.z]);
    guest.sendInput(GO);
    host.loaded();
    clock.run(host, 50, 100); // 5 s
    await tick();
    expect(host.sim.race.countdownLeft).toBe(3);
    expect(host.waiting()!.slots).toEqual([1]);
    expect(guest.snapCount).toBeGreaterThan(30); // el reloj sigue: los snapshots no se descartan
    expect(guest.view()!.karts.map((k) => [k.x, k.z])).toEqual(grid.map((p) => p.map((v) => Math.round(v * 1000) / 1000)));
    expect(guest.waiting()!.slots).toEqual([1]);
    expect(guest.waiting()!.left).toBeGreaterThan(14000);

    guest.loaded();
    await tick();
    clock.run(host, 1, 16);
    await tick();
    expect(host.waiting()).toBeNull();
    expect(guest.waiting()).toBeNull();
    expect(host.sim.race.countdownLeft).toBe(3); // el fundido no se le descuenta
    clock.run(host, 1, 5000); // un frame congelado tampoco le saca más que el recorte del bucle
    expect(host.sim.race.countdownLeft).toBeGreaterThan(2.7);
    clock.run(host, 40, 100);
    expect(host.sim.race.phase).toBe('racing');
  });

  it.each([['el Invitado', 1], ['el Anfitrión', 0]] as const)('espera: larga a los 20 s de reloj real si falta %s', async (_, late) => {
    const { clock, host, guest } = setup();
    const x0 = host.sim.karts[late].x;
    clock.run(host, 2, 50);
    await tick();
    if (late === 1) host.loaded();
    else guest.loaded();
    await tick();
    clock.run(host, 1, 19800); // un solo frame larguísimo: cuenta por reloj, no por pasos
    expect(host.waiting()!.slots).toEqual([late]);
    clock.run(host, 1, 200);
    await tick();
    expect(host.waiting()).toBeNull();
    expect(guest.waiting()).toBeNull();
    clock.run(host, 50, 100);
    expect(host.sim.race.phase).toBe('racing');
    expect(host.sim.karts[late].x).toBeCloseTo(x0); // quieto en la parrilla
  });

  it('espera: un Jugador que se va no traba la largada', async () => {
    const { clock, host, guestTransport } = setup();
    host.loaded();
    clock.run(host, 5, 100);
    expect(host.waiting()!.slots).toEqual([1]);
    guestTransport.leave();
    await tick();
    clock.run(host, 1, 16);
    expect(host.waiting()).toBeNull();
  });

  it('espera: cada Carrera vuelve a esperar y un `loaded` de un epoch viejo no cuenta', async () => {
    const { clock, host, guest, guestTransport } = setup();
    await loadAll(clock, host, guest);
    host.restart();
    host.loaded();
    guestTransport.send('loaded', { epoch: 0 });
    guestTransport.send('loaded', { epoch: '1' });
    await tick();
    clock.run(host, 5, 100);
    expect(host.waiting()!.slots).toEqual([1]);
    expect(guest.waiting()).not.toBeNull();
    guest.loaded();
    await tick();
    clock.run(host, 1, 16);
    expect(host.waiting()).toBeNull();
  });

  it('espera: el Invitado repite `loaded` cada 0,5 s hasta la largada', async () => {
    const clock = createClock();
    const net = createMemoryNetwork();
    const ht = net.join('host');
    const slots = [{ id: 'host', name: 'H' }, { id: 'guest', name: 'G' }];
    const guest = createClientSession(net.join('guest'), { hostId: 'host', slots, now: clock.now });
    let got = 0;
    ht.on('loaded', () => got++);
    const frames = async (n: number): Promise<void> => {
      for (let i = 0; i < n; i++) {
        clock.t += 100;
        guest.loaded();
      }
      await tick();
    };
    await frames(5);
    expect(got).toBe(0); // todavía no sabe en qué Carrera está
    ht.send('loading', { epoch: 0, slots: [0, 1], left: 20000 });
    await tick();
    await frames(11);
    expect(got).toBe(3);
    ht.send('loading', { epoch: 0, slots: [], left: 9000 });
    await tick();
    await frames(20);
    expect(got).toBe(3);
  });

  it('loaded y loading con datos inválidos se rechazan', () => {
    expect(decodeLoaded({ epoch: 2 })).toBe(2);
    for (const bad of [{ epoch: -1 }, { epoch: 1.5 }, { epoch: '1' }, {}, null]) expect(decodeLoaded(bad)).toBeNull();
    expect(decodeLoading({ epoch: 1, slots: [1], left: 1e9 }, 2)).toEqual({ epoch: 1, slots: [1], left: 20000 });
    for (const bad of [{ slots: [2], left: 1 }, { slots: [0, 0], left: 1 }, { slots: 'x', left: 1 }, { slots: [], left: null }]) {
      expect(decodeLoading({ epoch: 1, ...bad }, 2)).toBeNull();
    }
    expect(decodeLoading(null, 2)).toBeNull();
  });

  it('slotBot con un slot inválido se rechaza', () => {
    expect(decodeSlotBot({ slot: 1 }, 2)).toBe(1);
    for (const bad of [{ slot: 2 }, { slot: -1 }, { slot: 0.5 }, { slot: '1' }, {}, null]) expect(decodeSlotBot(bad, 2)).toBeNull();
  });
});
