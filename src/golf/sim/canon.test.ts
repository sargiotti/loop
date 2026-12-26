import { expect, it } from 'vitest';
import { CANON_HOLES } from './canon';
import { checkCourse, perfect } from './course.check';
import { advance, recover, startHole, strike } from './round';

checkCourse(CANON_HOLES, (canyon) => {
  it('al barranco es un Golpe más y se repite, y la pared de una meseta no se atraviesa', () => {
    const s = startHole(canyon[1], 1);
    const { x, z } = s.ball;
    const kinds: string[] = [];
    strike(s, { heading: Math.PI / 2, club: 0, power: 1, top: 0, side: 0, impact: perfect });
    for (let i = 0; i < 4000 && advance(s, 1 / 60, (e) => kinds.push(e.kind)); i++);
    expect(kinds).toContain('abyss');
    recover(s);
    expect([s.strokes, s.ball.x, s.ball.z]).toEqual([2, x, z]);
    // De frente contra la pared, 9 m más abajo del borde: rebota o cae, nunca queda adentro ni arriba.
    const w = startHole(canyon[0], 1);
    const { pin } = w.hole;
    let edge = pin.z;
    while (w.hole.field('land', pin.x, edge) < 0) edge += 1;
    Object.assign(w.ball, { mode: 'air', x: pin.x, z: edge + 12, y: w.hole.top(pin.x, pin.z) - 9, vx: 0, vz: -30, vy: 0, t: 1 });
    for (let i = 0; i < 240; i++) advance(w, 1 / 120, () => {});
    expect(w.hole.field('land', w.ball.x, w.ball.z)).toBeGreaterThan(-2);
  });
});
