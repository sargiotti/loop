import { expect, it } from 'vitest';
import { walkerAt } from './ball';
import { checkCourse, run } from './course.check';
import { buildHole, YARD } from './hole';
import type { Hole } from './hole';
import { ISLA_HOLES } from './holes';
import { NIEVE_HOLES } from './nieve';
import { advance, startHole } from './round';

checkCourse(NIEVE_HOLES, (snow) => {
  it('en el hielo la pelota sigue de largo y lo que se pasea la hace rebotar', () => {
    const beach = buildHole(ISLA_HOLES[0]);
    const rink = snow.find((h) => h.def.id === 'pinguinos')!;
    // Rasante, a 9 m/s: sobre el hielo llega bastante más lejos que en la calle de la playa.
    const slide = (h: Hole, x: number, y: number): number => {
      const s = startHole(h, 1);
      Object.assign(s.ball, { mode: 'roll', x: x * YARD, z: -y * YARD, y: h.height(x * YARD, -y * YARD), vx: 9, vy: 0, vz: 0, t: 0 });
      run(s);
      return s.ball.x - x * YARD;
    };
    expect(slide({ ...rink, movers: [] }, 60, 118)).toBeGreaterThan(2 * slide(beach, ...beach.def.route[0]));
    const w = rink.movers[0];
    const at = { x: 0, y: 0, z: 0, ahead: 0 };
    const s = startHole(rink, 1);
    walkerAt(w, 0.1, at);
    const kinds: string[] = [];
    Object.assign(s.ball, { mode: 'air', at: 0, t: 0, x: at.x - 2, z: at.z, y: at.y + 0.8, vx: 20, vy: 0, vz: 0 });
    for (let i = 0; i < 40; i++) advance(s, 1 / 120, (e) => kinds.push(e.kind));
    expect(kinds.some((k) => k === 'stone' || k === 'tree')).toBe(true);
    expect(s.ball.vx).toBeLessThan(0);
  });
});
