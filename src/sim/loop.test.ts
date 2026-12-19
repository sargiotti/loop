import { describe, expect, it } from 'vitest';
import testLoop from '../tracks/test-loop.json';
import { buildTrack } from './track';
import { createSimState, stepSim } from './loop';
import type { SimState } from './loop';

const DT = 1 / 60;
const GAS = { throttle: 1 as const, brake: 0 as const, steer: 0, drift: false };

function run(state: SimState, seconds: number): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) stepSim(state, DT);
}

describe('Carrera: cuenta regresiva y fin', () => {
  it('durante la cuenta regresiva el kart no se mueve aunque se acelere', () => {
    const state = createSimState(buildTrack(testLoop));
    const { x, z } = state.kart;
    state.input = { ...GAS };
    run(state, 2.5);
    expect(state.race.phase).toBe('countdown');
    expect(state.kart.x).toBe(x);
    expect(state.kart.z).toBe(z);
    expect(state.raceTime).toBe(0);
  });

  it('después de terminar, el input se ignora', () => {
    const state = createSimState(buildTrack(testLoop));
    state.race.racers[0].finished = true;
    state.race.phase = 'finished';
    state.input = { ...GAS };
    run(state, 2);
    expect(Math.hypot(state.kart.vx, state.kart.vz)).toBe(0);
  });
});
