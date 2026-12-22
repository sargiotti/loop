import { describe, expect, it } from 'vitest';
import { kartConfig as hitConfig } from './kartConfig';
import testLoop from '../tracks/test-loop.json';
import { buildTrack } from './track';
import { collideKarts, createSimState, stepSim } from './loop';
import type { SimState } from './loop';
import { raceConfig } from './race';

const DT = 1 / 60;
const GAS = { throttle: 1 as const, brake: 0 as const, steer: 0, drift: false, item: false };

function run(state: SimState, seconds: number): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) stepSim(state, DT);
}

describe('Carrera: cuenta regresiva y fin', () => {
  it('durante la cuenta regresiva el kart no se mueve aunque se acelere', () => {
    const state = createSimState(buildTrack(testLoop));
    const { x, z } = state.karts[0];
    state.inputs[0] = { ...GAS };
    run(state, 2.5);
    expect(state.race.phase).toBe('countdown');
    expect(state.karts[0].x).toBe(x);
    expect(state.karts[0].z).toBe(z);
    expect(state.raceTime).toBe(0);
  });

  it('después de terminar, el input se ignora', () => {
    const state = createSimState(buildTrack(testLoop));
    state.race.racers[0].finished = true;
    state.race.phase = 'finished';
    state.inputs[0] = { ...GAS };
    run(state, 2);
    expect(Math.hypot(state.karts[0].vx, state.karts[0].vz)).toBe(0);
  });

  it('con 2 Corredores termina 30 s después de que llega el primero', () => {
    const state = createSimState(buildTrack(testLoop), 2);
    run(state, 3.5);
    expect(state.race.phase).toBe('racing');
    state.race.racers[0].finished = true;
    state.race.racers[0].finishTime = state.raceTime;
    run(state, raceConfig.finishTimeout - 1);
    expect(state.race.phase).toBe('racing');
    run(state, 2);
    expect(state.race.phase).toBe('finished');
    expect(state.race.racers[1].finished).toBe(false);
  });
});

describe('varios karts', () => {
  it('createSimState con 4 karts los ubica en lugares distintos', () => {
    const state = createSimState(buildTrack(testLoop), 4);
    expect(state.karts).toHaveLength(4);
    expect(state.race.racers).toHaveLength(4);
    const keys = new Set(state.karts.map((k) => `${k.x.toFixed(2)},${k.z.toFixed(2)}`));
    expect(keys.size).toBe(4);
  });

  it('dos karts superpuestos quedan separados y sin velocidad de acercamiento', () => {
    const state = createSimState(buildTrack(testLoop), 2);
    run(state, 3.5); // fin de la cuenta regresiva
    const [a, b] = state.karts;
    b.x = a.x + 0.5;
    b.z = a.z;
    a.vx = 5;
    a.vz = 0;
    b.vx = -5;
    b.vz = 0;
    stepSim(state, DT);
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    expect(d).toBeGreaterThanOrEqual(1.8 - 1e-6);
    const nx = (a.x - b.x) / d;
    const nz = (a.z - b.z) / d;
    const vrel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
    expect(vrel).toBeGreaterThanOrEqual(-1e-9);
    expect(a.impact).toBeGreaterThan(0);
  });
});

describe('choques entre karts', () => {
  // Alcance por detrás: el de atrás a 28 m/s, el de adelante a `front`. Velocidades después del golpe.
  const rear = (front: number): [number, number] => {
    const { karts } = createSimState(buildTrack(testLoop), 2);
    Object.assign(karts[0], { x: 0, y: 0, z: 0, heading: 0, vx: 0, vz: 28 });
    Object.assign(karts[1], { x: 0, y: 0, z: 1.7, heading: 0, vx: 0, vz: front });
    collideKarts(karts, hitConfig);
    return [karts[0].vz, karts[1].vz];
  };
  it('un toque empuja al de adelante y casi no frena al de atrás', () => {
    const [a, b] = rear(22);
    expect(a).toBeGreaterThan(27);
    expect(b).toBeGreaterThanOrEqual(a - 1e-9); // no se atraviesan
    expect(b).toBeLessThan(29); // ni sale disparado
  });
  it('un golpe fuerte contra uno parado frena de verdad', () => {
    expect(rear(0)[0]).toBeLessThan(14);
  });
});
