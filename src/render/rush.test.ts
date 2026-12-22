import { describe, expect, it } from 'vitest';
import { createRush, rushConfig } from './rush';

const flat = { speed: 28, yawRate: 0, drifting: false, boosting: false, airborne: false, offTrack: false, spinning: false, respawning: false, impact: 0 };

describe('velocidad a tope', () => {
  it('aparece recién después de un rato, trae ráfagas y se va al derrapar', () => {
    const rush = createRush(() => 0.5);
    let gusts = 0;
    let was = false;
    for (let t = 0; t < 12; t += 1 / 60) {
      const r = rush.update(flat, 1 / 60);
      if (t < rushConfig.wait - 0.05) expect(r.level).toBe(0);
      if (r.gust > 0.4 && !was) gusts++;
      was = r.gust > 0.4;
    }
    expect(gusts).toBeGreaterThanOrEqual(3);
    let r = rush.update(flat, 1 / 60);
    expect(r.level).toBe(1);
    for (let i = 0; i < 20; i++) r = rush.update({ ...flat, drifting: true }, 1 / 60);
    expect(r).toEqual({ level: 0, gust: 0 });
  });
  it('no aparece lejos de la máxima', () => {
    const rush = createRush();
    for (let i = 0; i < 600; i++) expect(rush.update({ ...flat, speed: 20 }, 1 / 60).level).toBe(0);
  });
});
