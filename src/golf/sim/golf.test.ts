import { describe, expect, it } from 'vitest';
import { buildHole, YARD } from './hole';
import { CANON_HOLES } from './canon';
import { ISLA_HOLES } from './holes';
import { advance, preview, reach, recover, startHole, strike, suggest, zoneFor } from './round';
import { PUTTER } from './clubs';
import { cursorAt, judge, swingConfig } from './swing';
import type { PlayState } from './round';

const holes = ISLA_HOLES.map(buildHole);
const canyon = CANON_HOLES.map(buildHole);
const run = (s: PlayState): void => {
  for (let i = 0; i < 4000 && advance(s, 1 / 60, () => {}); i++);
};
const normal = { white: 1, pink: 1 };
const perfect = judge(0, normal);

describe('barra', () => {
  it('sube, vuelve y sigue de largo si no se toca', () => {
    expect(cursorAt(0).x).toBe(0);
    expect(cursorAt(swingConfig.upTime).x).toBeCloseTo(1);
    expect(cursorAt(swingConfig.upTime + swingConfig.downTime).x).toBeCloseTo(0);
    expect(cursorAt(99999).going).toBe('done');
  });
  it('sale para el lado de la barra en que se tocó, y justo sale recto', () => {
    expect(judge(0.06, normal).angle).toBeGreaterThan(1);
    expect(judge(-0.06, normal).angle).toBeLessThan(-1);
    expect(judge(0.01, normal)).toMatchObject({ quality: 'perfect', angle: 0, power: 1 });
  });
});

describe('hoyos', () => {
  it.each([...holes, ...canyon].map((h) => [h.def.id, h] as const))('%s: salida, ruta y bandera donde corresponden', (_, h) => {
    expect(h.surface(h.tee.x, h.tee.z)).toBe('tee');
    expect(h.surface(h.pin.x, h.pin.z)).toBe('green');
    for (const [x, y] of h.def.route) expect(h.surface(x * YARD, -y * YARD)).toBe('fairway');
  });
  it('al mar: un Golpe más y se repite; al arroyo: la corriente la deja en el banco de arena', () => {
    const at = (s: PlayState, x: number, y: number): void => void Object.assign(s.ball, { mode: 'air', x: x * YARD, z: -y * YARD, y: 12, vx: 0, vy: 0, vz: 0 });
    const sea = startHole(holes[5], 1);
    strike(sea, { heading: 0, club: 5, power: 1, top: 0, side: 0, impact: perfect });
    at(sea, 108, 108);
    run(sea);
    expect(sea.ball.mode).toBe('lost');
    recover(sea);
    expect(sea.strokes).toBe(2);
    expect(Math.hypot(sea.ball.x - sea.hole.tee.x, sea.ball.z - sea.hole.tee.z)).toBeLessThan(0.1);
    const river = startHole(holes[2], 1);
    strike(river, { heading: 0, club: 5, power: 1, top: 0, side: 0, impact: perfect });
    at(river, 110, 268);
    run(river);
    expect(river.ball.mode).toBe('rest');
    expect(Math.hypot(river.ball.x - 220 * YARD, river.ball.z + 221 * YARD)).toBeLessThan(1);
    expect(river.strokes).toBe(1);
  });
  it('en el cañón: 18 y par 72; al barranco es un Golpe más y se repite, y la pared de una meseta no se atraviesa', () => {
    expect(new Set(canyon.map((h) => h.def.id)).size).toBe(18);
    expect(canyon.reduce((n, h) => n + h.def.par, 0)).toBe(72);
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
  it('una columna de piedra devuelve la pelota', () => {
    const s = startHole(holes[7], 1);
    const p = s.hole.pillars[0];
    Object.assign(s.ball, { mode: 'air', x: p.x, z: p.z + 4, y: p.y + 4, vx: 0, vz: -30, vy: 0, t: 1 });
    let hit = false;
    for (let i = 0; i < 30; i++) advance(s, 1 / 120, (e) => (hit ||= e.kind === 'stone'));
    expect(hit).toBe(true);
    expect(s.ball.z).toBeGreaterThan(p.z);
  });
  it('por adentro del arco se pasa, la corona rebota, y el castillo se come el golpe', () => {
    const fly = (hole: number, x: number, z: number, y: number): { kinds: string[]; z: number } => {
      const s = startHole(holes[hole], 1);
      const kinds: string[] = [];
      Object.assign(s.ball, { mode: 'air', x, z: z + 7, y: s.hole.blockY + y, vx: 0, vz: -30, vy: 0, t: 1 });
      for (let i = 0; i < 60; i++) advance(s, 1 / 120, (e) => kinds.push(e.kind));
      return { kinds, z: s.ball.z - z };
    };
    const [arch, castle] = [holes[10], holes[9]].map((d) => startHole(d, 1).hole.blocks);
    const top = arch.reduce((a, b) => (b.base > a.base ? b : a));
    expect(fly(10, top.x, top.z, 12).kinds).not.toContain('stone');
    expect(fly(10, top.x, top.z, 25).kinds).toContain('stone');
    const hit = fly(9, castle[2].x, castle[2].z, 9);
    expect(hit.kinds).toContain('sand');
    expect(hit.z).toBeGreaterThan(0);
  });
  it('la Pista cierra en 18 y par 72; la copa del árbol frena y la isla de la caracola es toda arena', () => {
    expect([holes.length, holes.reduce((n, h) => n + h.def.par, 0)]).toEqual([18, 72]);
    const s = startHole(holes[12], 1);
    const leaf = s.hole.blocks.find((b) => b.of === 'tree')!;
    const kinds: string[] = [];
    Object.assign(s.ball, { mode: 'air', x: leaf.x, z: leaf.z + leaf.r + 4, y: leaf.base + 3, vx: 0, vz: -30, vy: 0, t: 1 });
    for (let i = 0; i < 60; i++) advance(s, 1 / 120, (e) => kinds.push(e.kind));
    expect(kinds).toContain('tree');
    const { hole } = startHole(holes[13], 1);
    for (const [x, y] of [[100, 90], [70, 120], [135, 140]]) expect(hole.surface(x * YARD, -y * YARD)).toBe('sand');
  });
  it('la mira muestra el efecto: pica donde va a picar el Golpe', () => {
    for (const club of [0, 6, 9]) for (const [top, side] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [-0.7, 0.7]]) {
      const s = startHole(holes[0], 1);
      const { heading } = suggest(s);
      Object.assign(s.wind, { x: 0, z: 0 });
      const [plain, seen] = [preview(s, heading, club, 0.9), preview(s, heading, club, 0.9, top, side)];
      const high = (p: typeof seen): number => Math.max(...p.path.map((v) => v[1]));
      if (top) expect(Math.sign(high(plain) - high(seen))).toBe(Math.sign(top));
      const right = (seen.x - plain.x) * Math.cos(heading) + (seen.z - plain.z) * Math.sin(heading);
      if (side) expect(right * Math.sign(side)).toBeGreaterThan(3);
      strike(s, { heading, club, power: 0.9, top, side, impact: perfect });
      let landed = false;
      for (let i = 0; i < 2400 && !landed; i++) advance(s, 1 / 120, () => (landed = true));
      expect(Math.hypot(s.ball.x - seen.x, s.ball.z - seen.z)).toBeLessThan(0.05);
    }
  });
  it('una pelota rápida no atraviesa el mástil', () => {
    const s = startHole(holes[0], 1);
    const { pin } = s.hole;
    Object.assign(s.ball, { mode: 'air', x: pin.x, z: pin.z + 3, y: pin.y + 1.2, vx: 0, vz: -28, vy: 0, t: 1 });
    let hit = false;
    for (let i = 0; i < 30; i++) advance(s, 1 / 120, (e) => (hit ||= e.kind === 'pole'));
    expect(hit).toBe(true);
  });
  it('la zona blanca se achica con piso malo, palo largo y fuerza a tope', () => {
    const s = startHole(holes[0], 1);
    const tee = zoneFor(s, 4, 0.8).white;
    expect(zoneFor(s, 0, 0.8).white).toBeLessThan(tee);
    expect(zoneFor(s, 4, 1).white).toBeLessThan(tee);
    Object.assign(s.ball, { x: s.hole.tee.x + 14 }); // pasto alto
    expect(zoneFor(s, 4, 0.8).white).toBeLessThan(tee);
  });
  // Un Jugador que sigue la sugerencia y clava todo tiene que andar cerca del Par, con cualquier viento.
  it.each([...holes, ...canyon].map((h) => [h.def.id, h] as const))('%s: se juega siguiendo la sugerencia', (_, h) => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = startHole(h, seed);
      while (s.ball.mode !== 'holed' && s.strokes < 12) {
        const a = suggest(s);
        const power = Math.min(1, a.distance / reach(s, a.club) + (a.club === PUTTER ? 0.06 : 0));
        strike(s, { heading: a.heading, club: a.club, power, top: 0, side: 0, impact: perfect });
        run(s);
        recover(s);
      }
      expect(s.strokes).toBeLessThanOrEqual(h.def.par + 1);
    }
  });
});
