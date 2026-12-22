import { afterEach, describe, expect, it } from 'vitest';
import testLoop from '../tracks/test-loop.json';
import { getTrack } from '../tracks';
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

describe('B-03a: los Bots y el salto del rosetón', () => {
  afterEach(() => {
    botConfig.difficulty = 'normal';
  });
  const nave = getTrack('nave-quemada');
  const jumpBranch = nave.branches.findIndex((b) => b.id === 'roseton');
  const fork = nave.branches[jumpBranch].from;

  // Semillas de 8 Bots: pasadas por la bifurcación, saltos y caídas al foso.
  function count(difficulty: 'easy' | 'normal' | 'hard', seeds: number): { passes: number; jumps: number; falls: number } {
    botConfig.difficulty = difficulty;
    const c = { passes: 0, jumps: 0, falls: 0 };
    for (let seed = 1; seed <= seeds; seed++) {
      const s = createSimState(nave, 8, seed, Array(8).fill(true));
      const near = s.karts.map(() => false);
      const jumping = s.karts.map(() => false);
      for (let i = 0; i < 60 * 260 && s.race.phase !== 'finished'; i++) {
        stepSim(s, DT);
        s.karts.forEach((k, j) => {
          const at = nave.branches[k.branch].samples[k.trackHint].s;
          const inside = k.branch === jumpBranch || (k.branch === 0 && at > fork - 30 && at < fork + 60);
          if (inside && !near[j]) c.passes++;
          near[j] = inside;
          if (k.branch === jumpBranch && k.airborne && !jumping[j]) {
            jumping[j] = true;
            c.jumps++;
          }
          if (jumping[j] && k.respawnTime > 0) c.falls++;
          if (!k.airborne) jumping[j] = false;
        });
      }
    }
    return c;
  }

  it.each(['normal', 'hard'] as const)('%s: salta entre el 15 y el 35 % de las pasadas y casi no cae', (difficulty) => {
    const c = count(difficulty, 10); // con 5, una sola Carrera mueve la cuenta más de un punto
    expect(c.jumps / c.passes).toBeGreaterThan(0.15);
    expect(c.jumps / c.passes).toBeLessThan(0.35);
    expect(c.falls / c.jumps).toBeLessThan(0.05);
  }, 120000);
  it('fácil: no lo toma', () => {
    expect(count('easy', 5).jumps).toBe(0);
  }, 120000);
});
