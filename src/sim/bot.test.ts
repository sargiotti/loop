import { describe, expect, it } from 'vitest';
import testLoop from '../tracks/test-loop.json';
import { buildTrack } from './track';
import { createSimState, stepSim } from './loop';
import type { SimState } from './loop';
import { botConfig } from './bot';
import { kartConfig } from './kartConfig';
import { computePositions } from './race';

const DT = 1 / 60;
const track = buildTrack(testLoop);

// Vuelta de referencia medida (Bot normal solo, con arrancada desde la parrilla): ~29 s la primera, ~26 s las siguientes.
const REFERENCE_LAP = 30;

function run(state: SimState, seconds: number): void {
  for (let i = 0, n = Math.round(seconds / DT); i < n; i++) stepSim(state, DT);
}

describe('Bot', () => {
  it('un Bot solo completa una vuelta en menos de 2 x la vuelta de referencia, sin quedar atascado', () => {
    botConfig.difficulty = 'normal';
    const s = createSimState(track, 1, 1, [true]);
    let stuck = 0;
    for (let i = 0; i < 60 * 2 * REFERENCE_LAP + 60 * 4 && s.race.racers[0].lapTimes.length < 1; i++) {
      stepSim(s, DT);
      stuck = Math.max(stuck, s.karts[0].stuckTime);
    }
    expect(s.race.racers[0].lapTimes.length).toBe(1);
    expect(s.race.racers[0].lapTimes[0]).toBeLessThan(2 * REFERENCE_LAP);
    expect(stuck).toBeLessThan(kartConfig.stuckTime / 2);
  });

  it('con la misma semilla, dos corridas dan las mismas posiciones', () => {
    const once = (): { order: number[]; xs: number[] } => {
      const s = createSimState(track, 6, 7, [false, true, true, true, true, true]);
      run(s, 40);
      const order = computePositions(s.race.racers).map((r) => s.race.racers.indexOf(r));
      return { order, xs: s.karts.map((k) => k.x) };
    };
    expect(once()).toEqual(once());
  });

  it('un Bot con Tuerca y un kart quieto justo adelante la dispara', () => {
    const s = createSimState(track, 2, 1, [true, false]);
    s.race.phase = 'racing';
    s.race.countdownLeft = 0;
    const a = s.karts[0];
    const b = s.karts[1];
    b.x = a.x + Math.sin(a.heading) * 15;
    b.z = a.z + Math.cos(a.heading) * 15;
    b.vx = b.vz = 0;
    s.kartItems[0].item = 'bolt';
    run(s, 0.1);
    expect(s.kartItems[0].item).toBeNull();
    expect(s.objects.some((o) => o.kind === 'bolt' && o.owner === 0)).toBe(true);
  });

  it('un Bot con Aceite y un kart pegado atrás lo suelta', () => {
    const s = createSimState(track, 2, 1, [true, false]);
    s.race.phase = 'racing';
    s.race.countdownLeft = 0;
    const a = s.karts[0];
    const b = s.karts[1];
    b.x = a.x - Math.sin(a.heading) * 8;
    b.z = a.z - Math.cos(a.heading) * 8;
    s.kartItems[0].item = 'oil';
    run(s, 0.1);
    expect(s.objects.some((o) => o.kind === 'oil')).toBe(true);
  });

  it('una parrilla de 8 Bots termina la Carrera', () => {
    const s = createSimState(track, 8, 3, Array(8).fill(true));
    run(s, 200);
    expect(s.race.racers.filter((r) => r.finished).length).toBeGreaterThanOrEqual(6);
  });
});
