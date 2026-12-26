import { describe, expect, it } from 'vitest';
import { buildHole, YARD } from './hole';
import { CANON_HOLES } from './canon';
import { ISLA_HOLES } from './holes';
import { NIEVE_HOLES } from './nieve';
import { walkerAt } from './ball';
import { advance, lieOf, preview, reach, recover, startHole, strike, suggest, zoneFor } from './round';
import { PUTTER } from './clubs';
import { cursorAt, judge, puttCursorAt, swingConfig } from './swing';
import type { PlayState } from './round';

const holes = ISLA_HOLES.map(buildHole);
const canyon = CANON_HOLES.map(buildHole);
const snow = NIEVE_HOLES.map(buildHole);
const run = (s: PlayState): void => {
  for (let i = 0; i < 4000 && advance(s, 1 / 60, () => {}); i++);
};
const normal = { white: 1, left: 1, right: 1 };
const perfect = judge(0, normal);

describe('barra', () => {
  it('sube, vuelve y sigue de largo si no se toca', () => {
    expect(cursorAt(0).x).toBe(0);
    expect(cursorAt(swingConfig.upTime).x).toBeCloseTo(1);
    expect(cursorAt(swingConfig.upTime + swingConfig.downTime).x).toBeCloseTo(0);
    expect(cursorAt(99999).going).toBe('done');
  });
  it('la del putter sube una vez, espera arriba y se suelta; usa la escala más corta que alcanza: 5, 10 o 30 pies', () => {
    expect(puttCursorAt(swingConfig.upTime / 2)).toEqual({ x: 0.5, going: 'up' });
    expect(puttCursorAt(swingConfig.upTime + 100)).toEqual({ x: 1, going: 'up' });
    expect(puttCursorAt(swingConfig.upTime + swingConfig.hold + 1).going).toBe('done');
    const s = startHole(holes[0], 1);
    const feet = (d: number, climb: number): number => {
      const flat = { ...s, hole: { ...s.hole, height: () => s.hole.pin.y - climb }, ball: { ...s.ball, x: s.hole.pin.x, z: s.hole.pin.z + (d / 3) * YARD } };
      return Math.round(reach(flat, PUTTER) * 3);
    };
    expect([feet(3, 0), feet(8, 0), feet(20, 0), feet(60, 0)]).toEqual([5, 10, 30, 30]);
    expect(feet(8, 0.15)).toBe(30); // cuesta arriba, la de 10 no llega
  });
  it('sale para el lado de la barra en que se tocó, y justo sale recto', () => {
    expect(judge(0.06, normal).angle).toBeGreaterThan(1);
    expect(judge(-0.06, normal).angle).toBeLessThan(-1);
    expect(judge(0.01, normal)).toMatchObject({ quality: 'perfect', angle: 0, power: 1 });
  });
});

describe('hoyos', () => {
  it.each([...holes, ...canyon, ...snow].map((h) => [h.def.id, h] as const))('%s: salida, ruta y bandera donde corresponden', (_, h) => {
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
  it('front spin y backspin: mismo vuelo, y al picar en el green siguen de largo o vuelven; con la otra flecha o sin clavarla, nada', () => {
    // Un green llano y sin viento: yardas del primer pique a donde queda.
    const h = { ...holes[0], height: () => 1, normal: (_x: number, _z: number, n: { x: number; y: number; z: number }) => Object.assign(n, { x: 0, y: 1, z: 0 }), surface: () => 'green' as const, trees: [], pillars: [], blocks: [] };
    const roll = (club: number, top: number, trick: 0 | 1 | -1, impact = perfect): { carry: number; after: number } => {
      const s = startHole(h, 1);
      Object.assign(s, { wind: { speed: 0, angle: 0, x: 0, z: 0 } });
      Object.assign(s.ball, { x: h.pin.x + 60, z: h.pin.z + 150, y: 1 });
      const z = s.ball.z;
      strike(s, { heading: 0, club, power: 1, top, side: 0, impact, trick });
      let carry = 0;
      for (let i = 0; i < 9000 && advance(s, 1 / 120, (e) => e.kind === 'bounce' && (carry ||= (z - s.ball.z) / YARD)); i++);
      return { carry, after: (z - s.ball.z) / YARD - carry };
    };
    const [seven, wedge] = [6, 10]; // hierro 7 y cuña de arena
    for (const club of [seven, wedge]) {
      const [plain, back, front] = [roll(club, -1, 0), roll(club, -1, -1), roll(club, 1, 1)];
      expect(back.carry).toBeCloseTo(plain.carry, 6);
      expect(plain.after).toBeGreaterThan(0);
      expect(back.after).toBeLessThan(club === wedge ? -4 : -1);
      expect(back.after).toBeGreaterThan(-6.5);
      expect(front.after).toBeGreaterThan(roll(club, 1, 0).after + 4);
      expect(roll(club, -1, 1)).toEqual(plain);
      const off = judge(0.05, normal);
      expect(roll(club, -1, -1, off)).toEqual(roll(club, -1, 0, off));
    }
  });
  it('en la nieve: 18 y par 72; en el hielo la pelota sigue de largo y lo que se pasea la hace rebotar', () => {
    expect(new Set(snow.map((h) => h.def.id)).size).toBe(18);
    expect(snow.reduce((n, h) => n + h.def.par, 0)).toBe(72);
    const rink = snow.find((h) => h.def.id === 'pinguinos')!;
    // Rasante, a 9 m/s: sobre el hielo llega bastante más lejos que en la calle de la playa.
    const slide = (h: (typeof snow)[number], x: number, y: number): number => {
      const s = startHole(h, 1);
      Object.assign(s.ball, { mode: 'roll', x: x * YARD, z: -y * YARD, y: h.height(x * YARD, -y * YARD), vx: 9, vy: 0, vz: 0, t: 0 });
      run(s);
      return s.ball.x - x * YARD;
    };
    expect(slide({ ...rink, movers: [] }, 60, 118)).toBeGreaterThan(2 * slide(holes[0], ...holes[0].def.route[0]));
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
  it('la zona cambia poco: el blanco se achica con piso malo, palo largo y fuerza; la roja se estira para el lado de la cuesta', () => {
    const s = startHole(holes[0], 1);
    const tee = zoneFor(s, 4, 0.8, 0);
    expect(tee.left).toBe(tee.right);
    expect(zoneFor(s, 0, 0.8, 0).white).toBeLessThan(tee.white);
    expect(zoneFor(s, 4, 1, 0).white).toBeLessThan(tee.white);
    Object.assign(s.ball, { x: s.hole.tee.x + 14 }); // pasto alto
    expect(zoneFor(s, 4, 0.8, 0).white).toBeLessThan(tee.white);
    // En una bajada, la derecha es más larga; dándose vuelta queda cuesta arriba y es la izquierda. Nunca se va de medida.
    const flat = { ...s, hole: { ...s.hole, surface: () => 'fairway' as const, height: (_x: number, z: number) => z * 0.08 } }; // cae hacia -z, que es adelante
    const [fall, climb] = [zoneFor(flat, 4, 0.8, 0), zoneFor(flat, 4, 0.8, Math.PI)];
    expect(fall.right).toBeGreaterThan(fall.left * 1.3);
    expect(climb.left).toBeGreaterThan(climb.right * 1.3);
    expect(judge(0.08, fall).quality).toBe('good');
    expect(judge(-0.08, fall).quality).toBe('bad');
  });
  it('el viento sale entero, de 1 a 9 y para cualquier lado', () => {
    const winds = Array.from({ length: 900 }, (_, i) => startHole(holes[i % 18], 1000 + i).wind);
    const count = (key: (w: (typeof winds)[number]) => number): number[] => {
      const n: number[] = [];
      for (const w of winds) n[key(w)] = (n[key(w)] ?? 0) + 1;
      return n;
    };
    const speeds = count((w) => w.speed);
    expect(speeds.length).toBe(10);
    for (let v = 1; v <= 9; v++) expect(speeds[v]).toBeGreaterThan(60); // parejo: 100 de cada uno
    for (const n of count((w) => Math.floor(((w.angle + Math.PI) / (Math.PI * 2)) * 8))) expect(n).toBeGreaterThan(70);
  });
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
  const play = (h: (typeof holes)[number], speed: number, angle: number): number => {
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
  // Un Jugador que sigue la sugerencia y clava todo tiene que andar cerca del Par.
  it.each([...holes, ...canyon, ...snow].map((h) => [h.def.id, h] as const))('%s: se juega siguiendo la sugerencia', (_, h) => {
    expect(play(h, 0, 0)).toBeLessThanOrEqual(h.def.par + 1);
  });
  it('con 9 de viento la sugerencia no propone un cruce imposible ni un palo que pega contra la loma', () => {
    for (const h of [canyon[3], holes[11]]) {
      const ahead = Math.atan2(h.pin.x - h.tee.x, h.tee.z - h.pin.z);
      for (const angle of [ahead + Math.PI, ahead + Math.PI / 2]) expect(play(h, 9, angle)).toBeLessThanOrEqual(h.def.par + 2);
    }
  });
});
