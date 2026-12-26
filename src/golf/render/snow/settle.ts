// Acomoda la utilería: si donde la pidió la escena hay calle, hielo, ladera, un árbol u otra cosa, busca el lugar libre más cercano.
import { YARD } from '../../sim/hole';
import type { Hole } from '../../sim/hole';

export interface Spot { x: number; z: number; r: number }
// Medio ancho que ocupa cada pieza en el suelo (m) y hasta cuánto puede variar el piso debajo
const FOOT: Record<string, readonly [r: number, uneven: number]> = {
  cabana: [5.2, 1], piedra1: [2, 1], piedra2: [1.7, 1], muneco: [0.9, 0.35], farol: [0.5, 0.35], serac: [4.4, 1.2], cristal: [6, 1.6],
};

// `calm`: m que se deja libres a los costados de cualquier tiro
export function settle(hole: Hole, piece: string, x: number, z: number, size: number, taken: readonly Spot[], calm = 7): [x: number, z: number] | null {
  const [foot, uneven] = FOOT[piece] ?? [1.5, 0.6];
  const r = foot * size;
  const line = [hole.def.tee, ...hole.def.route, hole.def.pin].map(([a, b]) => [a * YARD, -b * YARD] as const);
  const free = (px: number, pz: number): boolean => {
    if (hole.field('fairway', px, pz) < r + 1.6 || hole.field('green', px, pz) < r + 5 || hole.field('ice', px, pz) < r + 0.6 || hole.field('bunker', px, pz) < r + 1) return false;
    for (let i = 1; i < line.length; i++) {
      const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
      const [dx, dz] = [bx - ax, bz - az];
      const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(px - ax - dx * t, pz - az - dz * t) < r + calm) return false;
    }
    let [lo, hi] = [Infinity, -Infinity];
    for (let k = 0; k < 9; k++) {
      const y = k ? hole.far(px + Math.cos(k * 0.785) * r, pz + Math.sin(k * 0.785) * r) : hole.far(px, pz);
      [lo, hi] = [Math.min(lo, y), Math.max(hi, y)];
    }
    if (hi - lo > uneven) return false;
    return !hole.trees.some((q) => Math.hypot(q.x - px, q.z - pz) < q.r + r) && !taken.some((q) => Math.hypot(q.x - px, q.z - pz) < q.r + r);
  };
  for (let ring = 0; ring < 30; ring++) {
    const n = ring ? 6 + ring * 3 : 1;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const [px, pz] = [x + Math.cos(a) * ring * 1.3, z + Math.sin(a) * ring * 1.3];
      if (free(px, pz)) return [px, pz];
    }
  }
  return null;
}
