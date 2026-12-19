import { describe, expect, it } from 'vitest';
import { advanceRacer, computePositions, createRacer, raceConfig } from './race';
import type { Racer } from './race';

const L = 400; // longitud sintética de la Pista (m)

// Avanza el Corredor `steps` pasos de 1 m (módulo L) desde `from`, en la dirección `dir`. Devuelve la s final.
function drive(r: Racer, from: number, steps: number, clock: { t: number }, dir: 1 | -1 = 1): number {
  let s = from;
  for (let i = 0; i < steps; i++) {
    s = (((s + dir) % L) + L) % L;
    clock.t += 0.1;
    advanceRacer(r, s, clock.t, L);
  }
  return s;
}

describe('race', () => {
  it('recorrer la Pista 3 veces cierra 3 vueltas y los tiempos suman finishTime', () => {
    const r = createRacer();
    const clock = { t: 0 };
    let s = 0;
    for (let lap = 0; lap < raceConfig.laps; lap++) s = drive(r, s, L, clock);
    expect(r.lapTimes).toHaveLength(3);
    expect(r.finished).toBe(true);
    const sum = r.lapTimes.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(r.finishTime, 6);
    expect(r.lap).toBe(3);
  });

  it('cortar hacia atrás sobre la línea no suma vueltas', () => {
    const r = createRacer();
    const clock = { t: 0 };
    let s = drive(r, 0, 200, clock); // hasta la mitad
    s = drive(r, s, 200, clock, -1); // volver a la largada
    drive(r, s, 5, clock, -1); // cruzar la línea hacia atrás
    expect(r.lapTimes).toHaveLength(0);
    expect(r.lap).toBe(1);
    expect(r.finished).toBe(false);
    expect(r.progress).toBeLessThan(0);
  });

  it('saltear un checkpoint (de 0 a 2) no cierra la vuelta', () => {
    const r = createRacer();
    const clock = { t: 0 };
    advanceRacer(r, 0, 0, L);
    clock.t = 0.1;
    advanceRacer(r, 250, clock.t, L); // salta el sector 1: el checkpoint 1 no cuenta
    let s = drive(r, 250, 149, clock); // hasta s = 399
    drive(r, s, 1, clock); // cruza la línea
    expect(r.lapTimes).toHaveLength(0);
    expect(r.lap).toBe(1);
  });

  it('computePositions: terminado primero, luego por progress descendente', () => {
    const done = { ...createRacer(), finished: true, finishTime: 30, progress: 1200 };
    const far = { ...createRacer(), progress: 500 };
    const near = { ...createRacer(), progress: 100 };
    const order = computePositions([near, done, far]);
    expect(order).toEqual([done, far, near]);
  });
});
