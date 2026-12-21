import { SHOULDER_W, WALL_T } from '../sim/track';
import type { Branch, Track } from '../sim/track';

// Solape entre ramas en los empalmes. Lo comparten la malla (`track-mesh.ts`) y la altura visual del suelo
// (`road-surface.ts`): las dos deciden con lo mismo dónde hay borde a rayas, banquina y muro.

type V3 = [number, number, number];

// Índice espacial de las muestras de todas las ramas, para saber si un punto cae sobre otra rama (empalmes).
export interface RoadIndex {
  cells: Map<string, { sm: Branch['samples'][number]; bi: number }[]>;
}
export const CELL = 12;
export function buildRoadIndex(track: Track): RoadIndex {
  const cells: RoadIndex['cells'] = new Map();
  track.branches.forEach((br, bi) => {
    for (const sm of br.samples) {
      const key = `${Math.floor(sm.x / CELL)},${Math.floor(sm.z / CELL)}`;
      (cells.get(key) ?? cells.set(key, []).get(key)!).push({ sm, bi });
    }
  });
  return { cells };
}

// 2 = el punto cae sobre el asfalto de otra rama (a la misma altura); 1 = sobre su banquina o a menos de `margin` m de ella
// (por defecto, su muro); 0 = libre.
export function overlap(ctx: RoadIndex, own: number, p: V3, margin = WALL_T + 0.3): number {
  let res = 0;
  const cx = Math.floor(p[0] / CELL);
  const cz = Math.floor(p[2] / CELL);
  for (let i = cx - 1; i <= cx + 1; i++) {
    for (let j = cz - 1; j <= cz + 1; j++) {
      for (const { sm, bi } of ctx.cells.get(`${i},${j}`) ?? []) {
        if (bi === own) continue;
        const dx = p[0] - sm.x;
        const dz = p[2] - sm.z;
        const along = dx * sm.tx + dz * sm.tz;
        if (along > 1.2 || along < -1.2) continue;
        const lat = dx * sm.tz - dz * sm.tx;
        if (Math.abs(sm.y - lat * Math.tan(sm.bank) - p[1]) > 2.5) continue;
        const a = Math.abs(lat);
        if (a <= sm.w / 2 + 0.15) return 2;
        if (a <= sm.w / 2 + SHOULDER_W + margin) res = 1;
      }
    }
  }
  return res;
}

// Punto de la superficie de la rama en la muestra i, a `lat` m del eje (+ = izquierda), `up` m sobre el suelo.
export function surf(br: Branch, i: number, lat: number, up = 0): V3 {
  const sm = br.samples[i];
  return [sm.x + sm.tz * lat, sm.y - lat * Math.tan(sm.bank) + up, sm.z - sm.tx * lat];
}

// Por muestra y lado ([0] = izquierda, [1] = derecha): cuánto tapa otra rama el borde del asfalto.
export function edgeCover(ctx: RoadIndex, br: Branch, bi: number): Uint8Array[] {
  return [1, -1].map((side) => Uint8Array.from(br.samples, (sm, i) => overlap(ctx, bi, surf(br, i, (side * sm.w) / 2))));
}
