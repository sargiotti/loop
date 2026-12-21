import { SHOULDER_W, WALL_T } from '../sim/track';
import type { Branch, Track } from '../sim/track';

// Solape entre ramas en los empalmes. Lo comparten la malla (`track-mesh.ts`) y la altura visual del suelo
// (`road-surface.ts`): las dos deciden con lo mismo dónde hay borde a rayas, banquina y muro.

type V3 = [number, number, number];

// Índice espacial de las muestras de todas las ramas, para saber si un punto cae sobre otra rama (empalmes).
export interface RoadIndex {
  track: Track;
  cells: Map<string, { sm: Branch['samples'][number]; bi: number; i: number }[]>;
}
export const CELL = 12;
export function buildRoadIndex(track: Track): RoadIndex {
  const cells: RoadIndex['cells'] = new Map();
  track.branches.forEach((br, bi) => {
    br.samples.forEach((sm, i) => {
      const key = `${Math.floor(sm.x / CELL)},${Math.floor(sm.z / CELL)}`;
      (cells.get(key) ?? cells.set(key, []).get(key)!).push({ sm, bi, i });
    });
  });
  return { track, cells };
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

// m que el borde tiene que entrar en otro asfalto para quedar sin raya. Donde los dos bordes corren pegados, la raya la lleva
// la principal: la de la ruta se corta en cuanto entra.
const insideBy = (own: number): number => (own === 0 ? 0.15 : 0.02);
// ¿El punto cae dentro del asfalto dibujado de otra rama (el cuadrilátero de alguno de sus tramos), a la misma altura?
function onAsphalt(ctx: RoadIndex, own: number, p: V3): boolean {
  const inside = insideBy(own);
  const cx = Math.floor(p[0] / CELL);
  const cz = Math.floor(p[2] / CELL);
  for (let gx = cx - 1; gx <= cx + 1; gx++) {
    for (let gz = cz - 1; gz <= cz + 1; gz++) {
      for (const { sm, bi, i } of ctx.cells.get(`${gx},${gz}`) ?? []) {
        if (bi === own) continue;
        const br = ctx.track.branches[bi];
        const n = br.samples.length;
        if (!br.closed && i === n - 1) continue;
        const nx = br.samples[(i + 1) % n];
        const lat = (p[0] - sm.x) * sm.tz - (p[2] - sm.z) * sm.tx;
        if (Math.abs(lat) > sm.w || Math.abs(sm.y - lat * Math.tan(sm.bank) - p[1]) > 2.5) continue;
        const j = (i + 1) % n;
        const [a, b, c, d] = [surf(br, i, -sm.w / 2), surf(br, j, -nx.w / 2), surf(br, j, nx.w / 2), surf(br, i, sm.w / 2)];
        // Distancia con signo a cada lado; en los transversales no hay margen, que son cortes entre tramos seguidos.
        const side = (u: V3, v: V3): number => ((v[2] - u[2]) * (p[0] - u[0]) - (v[0] - u[0]) * (p[2] - u[2])) / Math.hypot(v[0] - u[0], v[2] - u[2]);
        if (side(a, b) >= inside && side(c, d) >= inside && side(b, c) >= 0 && side(d, a) >= 0) return true;
      }
    }
  }
  return false;
}

// Parte visible más larga de un segmento, como fracciones [t0, t1] (iguales si está todo tapado).
const PARTS = 8;
function openSpan(ctx: RoadIndex, own: number, a: V3, b: V3, parts = PARTS): [number, number] {
  let best: [number, number] = [0, 0];
  let from = 0;
  for (let k = 0; k <= parts; k++) {
    const t = (k + 0.5) / parts;
    if (k < parts && !onAsphalt(ctx, own, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t])) continue;
    if (k - from > (best[1] - best[0]) * parts) best = [from / parts, k / parts];
    from = k + 1;
  }
  return best;
}

export const ROUTE_RAISE = 0.04; // m que la losa de una ruta B gana al asfalto de la principal donde se solapan (sin z-fighting)
export const STRIPE_RAISE = 0.02; // bordes a rayas, sobre lo más alto que haya debajo
const STRIPE_MAX = 0.1; // m sobre su propia rama: por debajo de lo que el gálibo cuenta como obstáculo

// Altura del borde a rayas sobre la superficie de la simulación, por muestra y lado: en los empalmes sube sobre el piso de la
// otra rama, que si no lo tapa. `cover` = edgeCover.
export function stripeLift(ctx: RoadIndex, br: Branch, bi: number, cover: Uint8Array[]): Float32Array[] {
  const own = bi > 0 ? ROUTE_RAISE : 0;
  return [1, -1].map((side, k) =>
    Float32Array.from(br.samples, (s, i) => {
      if (cover[k][i] === 0) return own + STRIPE_RAISE;
      const p = surf(br, i, (side * s.w) / 2);
      let top = own;
      for (let gx = Math.floor(p[0] / CELL) - 1; gx <= Math.floor(p[0] / CELL) + 1; gx++) {
        for (let gz = Math.floor(p[2] / CELL) - 1; gz <= Math.floor(p[2] / CELL) + 1; gz++) {
          for (const { sm, bi: o } of ctx.cells.get(`${gx},${gz}`) ?? []) {
            if (o === bi) continue;
            const dx = p[0] - sm.x;
            const dz = p[2] - sm.z;
            const lat = dx * sm.tz - dz * sm.tx;
            if (Math.abs(dx * sm.tx + dz * sm.tz) > 0.6 || Math.abs(lat) > sm.w / 2 + SHOULDER_W) continue;
            const h = sm.y - lat * Math.tan(sm.bank) + (o > 0 ? ROUTE_RAISE : 0) - p[1];
            if (h < 0.5) top = Math.max(top, h);
          }
        }
      }
      return Math.min(STRIPE_MAX, top + STRIPE_RAISE);
    }),
  );
}

// Borde a rayas de cada tramo i -> i+1 y lado ([0] = izquierda, [1] = derecha): de t0 a t1, en pares. `cover` = edgeCover.
export function stripeSpans(ctx: RoadIndex, br: Branch, bi: number, cover: Uint8Array[]): Float32Array[] {
  const n = br.samples.length;
  return [1, -1].map((side, k) => {
    const out = new Float32Array(n * 2);
    for (let i = 0; i < (br.closed ? n : n - 1); i++) {
      const j = (i + 1) % n;
      const free = cover[k][i] === 0 && cover[k][j] === 0;
      out.set(free ? [0, 1] : openSpan(ctx, bi, surf(br, i, (side * br.samples[i].w) / 2), surf(br, j, (side * br.samples[j].w) / 2)), i * 2);
    }
    return out;
  });
}

// Punta de una ruta que sobresale del asfalto de la principal: su borde transversal también lleva raya. Laterales [lo, hi] de
// lo que sobresale (vacío si es menos de MIN_TIP).
const MIN_TIP = 0.6; // m
export function tipSpan(ctx: RoadIndex, br: Branch, bi: number, atEnd: boolean): [number, number] {
  if (br.closed) return [0, 0];
  const i = atEnd ? br.samples.length - 1 : 0;
  const w = br.samples[i].w;
  const [t0, t1] = openSpan(ctx, bi, surf(br, i, -w / 2), surf(br, i, w / 2), Math.ceil(w * 4));
  return (t1 - t0) * w < MIN_TIP ? [0, 0] : [(t0 - 0.5) * w, (t1 - 0.5) * w];
}

// Ancho libre (m, hasta `max`) del asfalto de la otra rama por fuera del borde de la muestra i, del lado `side`.
export function freeBeyond(ctx: RoadIndex, br: Branch, bi: number, i: number, side: number, max: number): number {
  const STEP = 0.1;
  let d = 0;
  while (d < max && onAsphalt(ctx, bi, surf(br, i, side * (br.samples[i].w / 2 + d + STEP)))) d += STEP;
  return d;
}
