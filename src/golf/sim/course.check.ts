// Lo que tiene que cumplir cualquier Hoyo de cualquier Pista. Cada Pista tiene su archivo de pruebas y así corren a la vez.
import { describe, expect, it } from 'vitest';
import { buildHole, YARD } from './hole';
import type { Hole, HoleDef } from './hole';
import { advance, lieOf, preview, reach, recover, startHole, strike, suggest } from './round';
import type { PlayState } from './round';
import { PUTTER } from './clubs';
import { judge } from './swing';

export const run = (s: PlayState): void => {
for (let i = 0; i < 4000 && advance(s, 1 / 60, () => {}); i++);
};
export const perfect = judge(0, { white: 1, left: 1, right: 1 });
const hit = (s: PlayState, heading: number, club: number, power: number): void => strike(s, { heading, club, power, top: 0, side: 0, impact: perfect });
// Prueba el tiro, mira cuánto lo corrió el viento y corrige mira, fuerza y palo. Si ahí no llega, apunta más corto.
const correct = (s: PlayState, a: ReturnType<typeof suggest>): [number, number, number] => {
  const strongest = ['tee', 'fairway'].includes(lieOf(s)) ? 0 : 2;
  let best: [number, number, number] = [a.heading, a.club, Math.min(1, a.distance / reach(s, a.club))];
  for (const part of [1, 0.85, 0.7, 0.55]) {
    const goal = preview(s, a.heading, a.club, Math.min(1, a.distance / reach(s, a.club)) * part);
    let [heading, club, power] = [a.heading, a.club, Math.min(1, a.distance / reach(s, a.club)) * part];
    for (let i = 0; i < 8; i++) {
      const trial: PlayState = { ...s, ball: { ...s.ball } };
      hit(trial, heading, club, power);
      let landed = false;
      for (let k = 0; k < 2400 && !landed; k++) if (!advance(trial, 1 / 120, () => (landed = true))) break;
      const [dx, dz] = [goal.x - trial.ball.x, goal.z - trial.ball.z];
      const [short, right] = [dx * Math.sin(heading) - dz * Math.cos(heading), dx * Math.cos(heading) + dz * Math.sin(heading)];
      if (Math.hypot(short, right) < 1.5) {
        run(trial);
        if (trial.ball.mode !== 'lost') return [heading, club, power];
        break;
      }
      heading += Math.atan2(right, goal.d * YARD);
      const yards = power * reach(s, club) + (short / YARD) * 0.9;
      while (club > strongest && yards > reach(s, club)) club--;
      power = Math.min(1, Math.max(0.05, yards / reach(s, club)));
      best = [heading, club, power];
    }
  }
  return best;
};
export const play = (h: Hole, speed: number, angle: number): number => {
  const s = startHole(h, 1);
  s.wind = { speed, angle, x: Math.sin(angle) * speed, z: -Math.cos(angle) * speed };
  while (s.ball.mode !== 'holed' && s.strokes < 12) {
    const a = suggest(s);
    if (a.club === PUTTER) hit(s, a.heading, PUTTER, Math.min(1, a.distance / reach(s, PUTTER) + 0.06));
    else if (speed) hit(s, ...correct(s, a));
    else hit(s, a.heading, a.club, Math.min(1, a.distance / reach(s, a.club)));
    run(s);
    recover(s);
  }
  return s.strokes;
};

export function checkCourse(defs: readonly HoleDef[], more?: (holes: Hole[]) => void): void {
  const holes = defs.map(buildHole);
  describe('hoyos', () => {
    it('18 distintos y par 72', () => {
      expect([new Set(defs.map((d) => d.id)).size, defs.reduce((n, d) => n + d.par, 0)]).toEqual([18, 72]);
    });
    it.each(holes.map((h) => [h.def.id, h] as const))('%s: salida, ruta y bandera donde corresponden', (_, h) => {
      expect(h.surface(h.tee.x, h.tee.z)).toBe('tee');
      expect(h.surface(h.pin.x, h.pin.z)).toBe('green');
      for (const [x, y] of h.def.route) expect(h.surface(x * YARD, -y * YARD)).toBe('fairway');
    });
    // Un Jugador que sigue la sugerencia y clava todo tiene que andar cerca del Par.
    it.each(holes.map((h) => [h.def.id, h] as const))('%s: se juega siguiendo la sugerencia', (_, h) => {
      expect(play(h, 0, 0)).toBeLessThanOrEqual(h.def.par + 1);
    });
  });
  if (more) describe('lo propio de la Pista', () => more(holes));
}
