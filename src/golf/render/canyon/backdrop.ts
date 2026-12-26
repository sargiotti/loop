// Lo que rodea a cada Hoyo del cañón y nadie tiene que acomodar a mano: mesetas de cerca y de lejos, globos y el cartel. Nada tapa la línea ni los atajos.
import { quality } from '../../../render/quality';
import { clamp, random, YARD } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import type { Prop } from '../beach/scenes';
import type { Butte } from './cliffs';
import type { CanyonScene, XY } from './scenes';

const low = quality.level === 'low';
const toSegment = (x: number, z: number, a: XY, b: XY): number => { // `a` y `b` en yardas; devuelve metros
  const [ax, az, bx, bz] = [a[0] * YARD, -a[1] * YARD, b[0] * YARD, -b[1] * YARD];
  const [dx, dz] = [bx - ax, bz - az];
  const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
// Metros hasta cualquier tiro posible: de cada punto de la ruta a cualquiera de los que siguen, así también quedan libres los atajos.
export function toShots(hole: Hole, x: number, z: number): number {
  const p = [hole.def.tee, ...hole.def.route, hole.def.pin];
  let best = Infinity;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) best = Math.min(best, toSegment(x, z, p[i], p[j]));
  return best;
}
const toLand = (hole: Hole, x: number, z: number): number =>
  hole.field('land', x, z) + Math.hypot(Math.max(0, hole.x0 - x, x - hole.x0 - hole.nx), Math.max(0, hole.z0 - z, z - hole.z0 - hole.nz));

export function backdrop(hole: Hole, scene: Pick<CanyonScene, 'buttes' | 'bare' | 'rail'> & { lone?: boolean }): Butte[] {
  const list: Butte[] = scene.buttes.map(([x, y, r, h, long, turn]) => ({ x: x * YARD, z: -y * YARD, r, h, long, turn }));
  if (scene.bare) return list;
  const r = random(hole.def.seed + 17);
  const span = (b: Butte): number => b.r * (1 + (b.long ?? 1)) * 0.5;
  const free = (b: Butte, room: number): boolean => {
    for (let k = 0; k < 10; k++) {
      const [u, v] = [Math.cos(k * 0.6283) * b.r * 1.25 * (b.long ?? 1), Math.sin(k * 0.6283) * b.r * 1.25];
      const [c, s] = [Math.cos(b.turn ?? 0), Math.sin(b.turn ?? 0)];
      const [x, z] = [b.x + u * c - v * s, b.z + u * s + v * c];
      if (toLand(hole, x, z) < room || toShots(hole, x, z) < room + 12) return false;
      if (scene.rail && toSegment(x, z, scene.rail.from, scene.rail.to) < 16) return false;
    }
    return list.every((q) => Math.hypot(q.x - b.x, q.z - b.z) > (span(q) + span(b)) * 1.12 + 14);
  };
  const [cx, cz] = [hole.x0 + hole.nx / 2, hole.z0 + hole.nz / 2];
  const fill = (many: number, reach: number, make: (x: number, z: number) => Butte, room: number): void => {
    for (let n = 0, tries = 0; n < many && tries < 900; tries++) {
      const b = make(cx + (r() - 0.5) * (hole.nx + reach), cz + (r() - 0.56) * (hole.nz + reach));
      if (!free(b, room)) continue;
      list.push(b);
      n++;
    }
  };
  // De cerca, a la altura del juego; de lejos, altas, para que cierren el horizonte
  fill(low ? 9 : 14, 380, (x, z) => ({ x, z, r: 27 + r() * 24, h: clamp(hole.top(x, z) * (0.8 + 0.85 * r()) + 8, 26, 96), long: 1 + r() * 0.7, turn: r() * 3.1 }), 30);
  if (scene.lone) return list; // el fondo lo cierran las cumbres
  fill(low ? 12 : 17, 980, (x, z) => ({ x, z, r: 58 + r() * 56, h: 72 + r() * 62, long: 1.1 + r() * 0.8, turn: r() * 3.1 }), 84);
  return list;
}

export function skyBalloons(hole: Hole, scene: CanyonScene, tall: readonly Butte[]): (readonly [x: number, y: number, high: number])[] {
  if (scene.balloons) return [...scene.balloons];
  const r = random(hole.def.seed + 29);
  const out: [number, number, number][] = [];
  for (let tries = 0; out.length < 6 && tries < 600; tries++) {
    const [x, z] = [hole.x0 + hole.nx / 2 + (r() - 0.5) * (hole.nx + 300), hole.z0 + hole.nz / 2 + (r() - 0.62) * (hole.nz + 260)];
    const high = clamp(hole.top(x, z) + 4 + r() * 46, 26, 100);
    if (toShots(hole, x, z) < 46 || out.some((q) => Math.hypot(q[0] * YARD - x, -q[1] * YARD - z) < 70)) continue;
    if (tall.some((b) => high < b.h + 8 && Math.hypot(b.x - x, b.z - z) < b.r * Math.max(1.3, (b.long ?? 1) * 1.25) + 12)) continue;
    out.push([x / YARD, -z / YARD, high]);
  }
  return out;
}

// El cartel: adelante y a la izquierda de la salida, de frente al Jugador.
export function board(hole: Hole): Prop {
  const [tee, to] = [hole.def.tee, hole.def.route[0] ?? hole.def.pin];
  const a = Math.atan2(to[0] - tee[0], to[1] - tee[1]);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  let [x, y] = [0, 0];
  for (let ahead = 15; ahead > 2; ahead--) { // en las mesetas chicas se arrima hasta que entra
    [x, y] = [tee[0] - 9.4 * c + ahead * s, tee[1] + ahead * c + 9.4 * s];
    if (hole.field('land', x * YARD, -y * YARD) < -2 && (!hole.def.place || hole.top(x * YARD, -y * YARD) > hole.def.teeRise! - 0.7)) break; // en la montaña, arriba de la loma de salida
  }
  return ['cartel', x, y, 16 - (a * 180) / Math.PI, 1.2];
}
