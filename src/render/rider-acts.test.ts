import { describe, expect, it } from 'vitest';
import { createRiderActs } from './rider-acts';
import type { KartFrame } from './scene';

const kart = (over: Partial<KartFrame>): KartFrame =>
  ({ x: 0, y: 0, z: 0, heading: 0, driftSlide: 0, steer: 0, speed: 25, trick: 0, item: null, drifting: false, airborne: false, spinning: false, respawning: false, ...over }) as KartFrame;

// Corre `secs` y devuelve lo más rápido que se movió la mano (m/s) y lo más arriba que llegó el gesto.
function run(acts: ReturnType<typeof createRiderActs>, secs: number, frames: (t: number) => KartFrame[]) {
  const dt = 1 / 60;
  let fastest = 0;
  let top = 0;
  let before: number[] | null = null;
  for (let t = 0; t < secs; t += dt) {
    acts.update(frames(t), ['brian', 'nona'], dt);
    const a = acts.act(0)!;
    const hand = a.hand.map((v) => v * a.w);
    if (before) fastest = Math.max(fastest, Math.hypot(...hand.map((v, i) => v - before![i])) / dt);
    before = hand;
    top = Math.max(top, a.w);
  }
  return { fastest, top };
}

describe('gestos del Personaje', () => {
  it('tira el Ítem y vuelve al volante sin saltos', () => {
    const acts = createRiderActs();
    const { fastest, top } = run(acts, 3, (t) => [kart({ item: t > 0.5 && t < 1 ? 'bolt' : null })]);
    expect(top).toBeGreaterThan(0.95);
    expect(fastest).toBeLessThan(9);
    expect(acts.act(0)!.w).toBe(0);
  });
  it('saluda al que pasa, del lado en que quedó', () => {
    const acts = createRiderActs();
    run(acts, 0.5, (t) => [kart({ z: t * 20 }), kart({ x: 2, z: 5 })]); // +x = izquierda con rumbo 0
    expect(acts.act(0)!.w).toBeGreaterThan(0.2);
    expect(acts.act(0)!.side).toBe(-1);
    expect(acts.act(0)!.prop).toBeGreaterThan(0.5); // con su objeto en la mano
  });
  it('en un Trompo no suelta el volante', () => {
    const acts = createRiderActs();
    expect(run(acts, 1, (t) => [kart({ spinning: true, item: t > 0.3 ? 'oil' : null })]).top).toBe(0);
  });
});
