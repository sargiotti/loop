import { describe, expect, it } from 'vitest';
import testLoop from '../tracks/test-loop.json';
import { buildTrack } from './track';
import { createSimState, stepSim } from './loop';
import type { SimState } from './loop';
import { queryTrack } from './track';
import { BOX_COUNT, itemConfig } from './items';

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
    expect(s.kartItems[0].item).toBe('nitro');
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
