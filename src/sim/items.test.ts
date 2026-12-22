import { describe, expect, it } from 'vitest';
import testLoop from '../tracks/test-loop.json';
import { buildTrack } from './track';
import { createSimState, stepSim } from './loop';
import type { SimState } from './loop';
import { queryTrack } from './track';
import { BOX_COUNT, drawItem, itemConfig, NUT_MAX_BOUNCES } from './items';
import type { ItemObject } from './items';
import { forwardSpeed } from './kart';

const DT = 1 / 60;
const track = buildTrack(testLoop);
const idle = { throttle: 0 as const, brake: 0 as const, steer: 0, drift: false, item: false };

function racing(count = 1): SimState {
  const s = createSimState(track, count);
  s.race.phase = 'racing';
  s.race.countdownLeft = 0;
  return s;
}
const run = (s: SimState, sec: number): void => {
  for (let i = 0; i < Math.round(sec / DT); i++) stepSim(s, DT);
};
const place = (s: SimState, kart: number, box: number): void => {
  const k = s.karts[kart];
  k.x = s.boxes[box].x;
  k.z = s.boxes[box].z;
  k.trackHint = queryTrack(track, k.x, k.z).index;
};
const onBox = (s: SimState, box = 0): void => place(s, 0, box);

describe('Cajas de Ítems', () => {
  it('hay 3 filas de 4 cajas', () => {
    expect(createSimState(track).boxes).toHaveLength(BOX_COUNT);
  });

  it('atravesar una caja sin Ítem da uno tras la ruleta y apaga la caja 3 s', () => {
    const s = racing();
    onBox(s);
    stepSim(s, DT);
    expect(s.kartItems[0].item).toBeNull();
    expect(s.kartItems[0].roll).toBeGreaterThan(0);
    expect(s.boxes[0].cooldown).toBeGreaterThan(2.9);
    s.boxes[11].cooldown = 99;
    place(s, 0, 11); // se aleja
    run(s, itemConfig.rollTime + 0.1);
    expect(s.kartItems[0].item).not.toBeNull();
    run(s, 1.5);
    expect(s.boxes[0].cooldown).toBeGreaterThan(0);
    run(s, 1.0);
    expect(s.boxes[0].cooldown).toBe(0);
  });

  it('con Ítem, otra caja no lo cambia pero se apaga igual', () => {
    const s = racing();
    s.kartItems[0].item = 'bolt';
    onBox(s, 1);
    stepSim(s, DT);
    expect(s.kartItems[0].item).toBe('bolt');
    expect(s.kartItems[0].roll).toBe(0);
    expect(s.boxes[1].cooldown).toBeGreaterThan(0);
  });

  it('usar Nitro sube boostTimeLeft y vacía el Ítem; mantener no repite', () => {
    const s = racing();
    s.kartItems[0].item = 'nitro';
    s.inputs[0] = { ...idle, item: true };
    stepSim(s, DT);
    expect(s.kartItems[0].item).toBeNull();
    expect(s.karts[0].boostTimeLeft).toBeGreaterThan(itemConfig.nitroTime - 0.1);
    s.kartItems[0].item = 'nitro';
    stepSim(s, DT); // sigue apretado: no vuelve a usar
    expect(s.kartItems[0].item).toBe('nitro');
  });

  it('misma semilla y mismos inputs dan los mismos Ítems', () => {
    const play = (): (string | null)[] => {
      const s = racing(2);
      const out: (string | null)[] = [];
      for (let b = 0; b < 6; b++) {
        place(s, 0, b);
        place(s, 1, b + 6);
        run(s, 1.2);
        out.push(s.kartItems[0].item, s.kartItems[1].item);
        s.kartItems.forEach((k) => (k.item = null));
      }
      return out;
    };
    expect(play()).toEqual(play());
  });
});

const nut = (over: Partial<ItemObject>): ItemObject => ({ kind: 'bolt', x: 0, z: 0, heading: 0, owner: 1, life: 8, speed: 45, bounces: 0, id: 1, ...over });

describe('Tuerca, Aceite y Trompo', () => {
  it('una Tuerca que viene de atrás le pega a un kart quieto; en Trompo acelerar no lo mueve', () => {
    const s = racing(2);
    const k = s.karts[0];
    s.objects.push(nut({ x: k.x - Math.sin(k.heading) * 10, z: k.z - Math.cos(k.heading) * 10, heading: k.heading }));
    run(s, 0.5);
    expect(s.objects).toHaveLength(0);
    expect(k.spinTime).toBeGreaterThan(0);
    s.inputs[0] = { ...idle, throttle: 1 };
    run(s, k.spinTime - 0.05);
    expect(forwardSpeed(k)).toBeLessThan(0.5);
  });

  it('la Tuerca rebota en la pared (cambia el signo en la normal) y desaparece al 5.º rebote', () => {
    const s = racing(1);
    const sm = track.samples[10];
    const nx = sm.tz;
    const nz = -sm.tx;
    const edge = track.width / 2 + 4 - 3;
    s.karts[0].x = sm.x - sm.tx * 50; // lejos de la Tuerca
    s.karts[0].z = sm.z - sm.tz * 50;
    const o = nut({ x: sm.x + nx * edge, z: sm.z + nz * edge, heading: Math.atan2(nx, nz), owner: 0 });
    s.objects.push(o);
    run(s, 0.3);
    expect(s.objects).toHaveLength(1);
    expect(Math.sin(o.heading) * nx + Math.cos(o.heading) * nz).toBeLessThan(0);
    expect(o.bounces).toBe(1);
    // Rebotes sucesivos: se fuerza otro choque hasta el límite.
    for (let b = 1; b < NUT_MAX_BOUNCES; b++) {
      o.x = sm.x + nx * edge;
      o.z = sm.z + nz * edge;
      o.heading = Math.atan2(nx, nz);
      run(s, 0.3);
    }
    expect(s.objects).toHaveLength(0);
  });

  it('pisar Aceite da Trompo y borra la mancha; con inmunidad otra mancha no hace nada', () => {
    const s = racing(1);
    const k = s.karts[0];
    s.objects.push({ kind: 'oil', x: k.x, z: k.z, heading: 0, owner: 0, life: 20, speed: 0, bounces: 0, id: 1 });
    stepSim(s, DT);
    expect(k.spinTime).toBeGreaterThan(0);
    expect(s.objects).toHaveLength(0);
    run(s, itemConfig.spinTime + 0.1);
    expect(k.spinTime).toBe(0);
    expect(k.spinImmune).toBeGreaterThan(0);
    s.objects.push({ kind: 'oil', x: k.x, z: k.z, heading: 0, owner: 0, life: 20, speed: 0, bounces: 0, id: 1 });
    stepSim(s, DT);
    expect(k.spinTime).toBe(0);
    expect(s.objects).toHaveLength(1);
  });

  it('la Tuerca no le pega a su dueño antes del primer rebote y sí después', () => {
    const s = racing(1);
    const k = s.karts[0];
    const aim = { x: k.x - Math.sin(k.heading) * 3, z: k.z - Math.cos(k.heading) * 3, heading: k.heading, owner: 0 };
    s.objects.push(nut({ ...aim, bounces: 0, id: 1 }));
    run(s, 0.2);
    expect(k.spinTime).toBe(0);
    s.objects.length = 0;
    s.objects.push(nut({ ...aim, bounces: 1 }));
    run(s, 0.2);
    expect(k.spinTime).toBeGreaterThan(0);
  });

  it('la Tuerca atraviesa a un kart en Trompo o inmune sin gastarse', () => {
    const s = racing(1);
    const k = s.karts[0];
    const o = nut({ x: k.x - Math.sin(k.heading) * 2, z: k.z - Math.cos(k.heading) * 2, heading: k.heading, owner: 0, bounces: 1 });
    s.objects.push(o);
    k.spinTime = 5;
    run(s, 0.1);
    expect(s.objects).toHaveLength(1);
    k.spinTime = 0;
    k.spinImmune = 5;
    o.x = k.x - Math.sin(k.heading) * 2;
    o.z = k.z - Math.cos(k.heading) * 2;
    o.heading = k.heading;
    run(s, 0.1);
    expect(s.objects).toHaveLength(1);
  });

  it('el sorteo da más Nitro a los últimos que al primero', () => {
    const count = (pos: number): number => {
      const rng = { s: 123 };
      let n = 0;
      for (let i = 0; i < 2000; i++) if (drawItem(rng, pos, 8) === 'nitro') n++;
      return n;
    };
    expect(count(7)).toBeGreaterThan(count(0) * 2);
  });
});
