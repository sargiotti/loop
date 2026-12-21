import * as THREE from 'three';

// Niveles de detalle por colapso de aristas con error cuadrático (Garland-Heckbert): cada colapso lleva un vértice sobre
// un vecino, nunca a un promedio, así las aristas y la silueta de la pieza quedan donde estaban. Conserva normales y UV.

const BORDER = 30; // peso del canto de una lámina abierta: sin él, los bordes de los muros se comían primero
const SEAM = 1e-3; // costo relativo (por largo² y área) de cruzar una costura de la textura
const FLIP = 0.2; // coseno mínimo entre la normal de una cara antes y después del colapso

// Suma a la matriz `o` (10 términos) el plano n·p + d = 0 con peso w.
function addPlane(q: Float64Array, o: number, nx: number, ny: number, nz: number, d: number, w: number): void {
  const p = [nx, ny, nz, d];
  let k = o;
  for (let i = 0; i < 4; i++) for (let j = i; j < 4; j++) q[k++] += w * p[i] * p[j];
}

// Montículo binario por costo, con las entradas viejas marcadas por versión (se descartan al salir).
interface Move { cost: number; from: number; to: number; stamp: number }
function push(h: Move[], m: Move): void {
  let i = h.push(m) - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (h[p].cost <= m.cost) break;
    h[i] = h[p];
    i = p;
  }
  h[i] = m;
}
function pop(h: Move[]): Move | undefined {
  const top = h[0];
  const last = h.pop();
  if (!last || h.length === 0) return top;
  let i = 0;
  for (;;) {
    let c = 2 * i + 1;
    if (c >= h.length) break;
    if (c + 1 < h.length && h[c + 1].cost < h[c].cost) c++;
    if (h[c].cost >= last.cost) break;
    h[i] = h[c];
    i = c;
  }
  h[i] = last;
  return top;
}

// Devuelve una geometría nueva de a lo sumo `maxTris` triángulos (o los que se pueda sin dar vuelta caras).
export function simplify(src: THREE.BufferGeometry, maxTris: number): THREE.BufferGeometry {
  const sp = src.getAttribute('position');
  const sn = src.getAttribute('normal');
  const su = src.getAttribute('uv');
  const corner = (k: number): number => (src.index ? src.index.getX(k) : k);
  const nTri = (src.index ? src.index.count : sp.count) / 3;

  // Puntos: vértices con la misma posición. Esquinas: tres por cara, cada una con su punto, su UV y su normal.
  const ids = new Map<string, number>();
  const P: number[] = [];
  const pt = new Int32Array(nTri * 3);
  const uv = new Float64Array(nTri * 6);
  const nor = new Float64Array(nTri * 9);
  for (let k = 0; k < nTri * 3; k++) {
    const v = corner(k);
    const key = `${sp.getX(v).toFixed(5)},${sp.getY(v).toFixed(5)},${sp.getZ(v).toFixed(5)}`;
    let id = ids.get(key);
    if (id === undefined) {
      ids.set(key, (id = P.length / 3));
      P.push(sp.getX(v), sp.getY(v), sp.getZ(v));
    }
    pt[k] = id;
    if (su) uv.set([su.getX(v), su.getY(v)], k * 2);
    nor.set([sn.getX(v), sn.getY(v), sn.getZ(v)], k * 3);
  }
  const n = P.length / 3;
  const alive = new Uint8Array(nTri).fill(1);
  const faces: number[][] = Array.from({ length: n }, () => []); // caras de cada punto
  const Q = new Float64Array(n * 10);
  const N = [0, 0, 0]; // normal sin normalizar de la última cara medida
  const measure = (a: number, b: number, c: number): number => {
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    N[0] = uy * vz - uz * vy;
    N[1] = uz * vx - ux * vz;
    N[2] = ux * vy - uy * vx;
    return Math.hypot(N[0], N[1], N[2]);
  };
  let left = 0;
  const edges = new Map<number, number>(); // arista -> cara, o -1 si la comparten varias
  for (let t = 0; t < nTri; t++) {
    const [a, b, c] = [pt[t * 3], pt[t * 3 + 1], pt[t * 3 + 2]];
    const len = measure(a, b, c);
    if (a === b || b === c || a === c || len < 1e-12) {
      alive[t] = 0;
      continue;
    }
    left++;
    const [x, y, z] = [N[0] / len, N[1] / len, N[2] / len];
    const d = -(x * P[a * 3] + y * P[a * 3 + 1] + z * P[a * 3 + 2]);
    for (const v of [a, b, c]) {
      faces[v].push(t);
      addPlane(Q, v * 10, x, y, z, d, len / 2);
    }
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const key = Math.min(u, v) * n + Math.max(u, v);
      edges.set(key, edges.has(key) ? -1 : t);
    }
  }
  // Cantos libres: un plano perpendicular a la cara, a lo largo del canto.
  for (const [key, t] of edges) {
    if (t < 0) continue;
    const u = Math.floor(key / n);
    const v = key % n;
    const len = measure(pt[t * 3], pt[t * 3 + 1], pt[t * 3 + 2]);
    const e = [P[v * 3] - P[u * 3], P[v * 3 + 1] - P[u * 3 + 1], P[v * 3 + 2] - P[u * 3 + 2]];
    const l = Math.hypot(e[0], e[1], e[2]);
    const m = [(e[1] * N[2] - e[2] * N[1]) / (l * len), (e[2] * N[0] - e[0] * N[2]) / (l * len), (e[0] * N[1] - e[1] * N[0]) / (l * len)];
    const d = -(m[0] * P[u * 3] + m[1] * P[u * 3 + 1] + m[2] * P[u * 3 + 2]);
    for (const w of [u, v]) addPlane(Q, w * 10, m[0], m[1], m[2], d, l * l * BORDER);
  }

  const slot = (t: number, v: number): number => (pt[t * 3] === v ? t * 3 : pt[t * 3 + 1] === v ? t * 3 + 1 : pt[t * 3 + 2] === v ? t * 3 + 2 : -1);
  const sameUv = (a: number, b: number): boolean => Math.abs(uv[a * 2] - uv[b * 2]) + Math.abs(uv[a * 2 + 1] - uv[b * 2 + 1]) < 1e-4;
  // Esquina de `to` que continúa a la esquina `c` de `from` por una cara que se borra (misma isla de la textura), o -1.
  const partner = (c: number, from: number, to: number): number => {
    for (const t of faces[from]) {
      if (!alive[t]) continue;
      const o = slot(t, to);
      if (o >= 0 && sameUv(slot(t, from), c)) return o;
    }
    return -1;
  };
  const costOf = (from: number, to: number): number => {
    const [x, y, z] = [P[to * 3], P[to * 3 + 1], P[to * 3 + 2]];
    const a = from * 10, b = to * 10;
    const q = (k: number): number => Q[a + k] + Q[b + k];
    const err = q(0) * x * x + 2 * q(1) * x * y + 2 * q(2) * x * z + 2 * q(3) * x + q(4) * y * y + 2 * q(5) * y * z + 2 * q(6) * y + q(7) * z * z + 2 * q(8) * z + q(9);
    const len2 = (x - P[from * 3]) ** 2 + (y - P[from * 3 + 1]) ** 2 + (z - P[from * 3 + 2]) ** 2;
    let seam = 0;
    for (const t of faces[from]) if (alive[t] && slot(t, to) < 0 && partner(slot(t, from), from, to) < 0) seam += measure(pt[t * 3], pt[t * 3 + 1], pt[t * 3 + 2]) / 2;
    return Math.max(0, err) + SEAM * seam * len2 + 1e-9 * len2;
  };
  const stamp = new Int32Array(n);
  const heap: Move[] = [];
  const queue = (from: number): void => {
    const seen = new Set<number>();
    for (const t of faces[from]) if (alive[t]) for (let k = 0; k < 3; k++) seen.add(pt[t * 3 + k]);
    seen.delete(from);
    for (const to of seen) push(heap, { cost: costOf(from, to), from, to, stamp: stamp[from] + stamp[to] });
  };
  for (let v = 0; v < n; v++) queue(v);

  const flips = (from: number, to: number): boolean => {
    for (const t of faces[from]) {
      if (!alive[t] || slot(t, to) >= 0) continue;
      const v = [pt[t * 3], pt[t * 3 + 1], pt[t * 3 + 2]];
      const l0 = measure(v[0], v[1], v[2]);
      const [x, y, z] = N;
      const w = v.map((q) => (q === from ? to : q));
      const l1 = measure(w[0], w[1], w[2]);
      if (l1 < 1e-12 || x * N[0] + y * N[1] + z * N[2] < FLIP * l0 * l1) return true;
    }
    return false;
  };
  while (left > maxTris) {
    const m = pop(heap);
    if (!m) break;
    const { from, to } = m;
    if (m.stamp !== stamp[from] + stamp[to] || faces[from].length === 0 || flips(from, to)) continue;
    // Primero se decide la UV y la normal nuevas de cada esquina (con la malla sin tocar) y después se escribe.
    const edits: { c: number; uv: [number, number]; n: [number, number, number] }[] = [];
    for (const t of faces[from]) {
      if (!alive[t] || slot(t, to) >= 0) continue;
      const c = slot(t, from);
      const p = partner(c, from, to);
      if (p >= 0) {
        edits.push({ c, uv: [uv[p * 2], uv[p * 2 + 1]], n: [nor[p * 3], nor[p * 3 + 1], nor[p * 3 + 2]] });
        continue;
      }
      // Costura: la textura de la cara sigue con su misma proyección hasta el punto nuevo.
      const [a, b] = [t * 3 + ((c + 1) % 3), t * 3 + ((c + 2) % 3)];
      const rel = (q: number): [number, number, number] => [0, 1, 2].map((k) => P[q * 3 + k] - P[from * 3 + k]) as [number, number, number];
      const dot = (u: number[], v: number[]): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
      const [ea, eb, et] = [rel(pt[a]), rel(pt[b]), rel(to)];
      const [aa, ab, bb, at, bt] = [dot(ea, ea), dot(ea, eb), dot(eb, eb), dot(ea, et), dot(eb, et)];
      const det = aa * bb - ab * ab;
      const s = det > 1e-14 ? THREE.MathUtils.clamp((at * bb - bt * ab) / det, -1, 1) : 0;
      const r = det > 1e-14 ? THREE.MathUtils.clamp((bt * aa - at * ab) / det, -1, 1) : 0;
      const at2 = (k: number): number => uv[c * 2 + k] + s * (uv[a * 2 + k] - uv[c * 2 + k]) + r * (uv[b * 2 + k] - uv[c * 2 + k]);
      edits.push({ c, uv: [at2(0), at2(1)], n: [nor[c * 3], nor[c * 3 + 1], nor[c * 3 + 2]] });
    }
    for (const t of faces[from]) {
      if (!alive[t]) continue;
      if (slot(t, to) >= 0) {
        alive[t] = 0;
        left--;
      } else faces[to].push(t);
    }
    for (const e of edits) {
      pt[e.c] = to;
      uv.set(e.uv, e.c * 2);
      nor.set(e.n, e.c * 3);
    }
    faces[from] = [];
    faces[to] = faces[to].filter((t) => alive[t]);
    for (let k = 0; k < 10; k++) Q[to * 10 + k] += Q[from * 10 + k];
    // Cambiaron las caras de `to` y de sus vecinos: sus movimientos se vuelven a costear.
    const around = new Set<number>([to]);
    for (const t of faces[to]) for (let k = 0; k < 3; k++) around.add(pt[t * 3 + k]);
    stamp[from]++;
    for (const v of around) stamp[v]++;
    for (const v of around) queue(v);
  }

  // Salida indexada: se unen las esquinas idénticas.
  const pos: number[] = [];
  const on: number[] = [];
  const ou: number[] = [];
  const idx: number[] = [];
  const verts = new Map<string, number>();
  for (let t = 0; t < nTri; t++) {
    if (!alive[t]) continue;
    for (let c = t * 3; c < t * 3 + 3; c++) {
      const v = pt[c];
      const key = `${v},${uv[c * 2].toFixed(4)},${uv[c * 2 + 1].toFixed(4)},${nor[c * 3].toFixed(2)},${nor[c * 3 + 1].toFixed(2)},${nor[c * 3 + 2].toFixed(2)}`;
      let i = verts.get(key);
      if (i === undefined) {
        verts.set(key, (i = pos.length / 3));
        pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
        on.push(nor[c * 3], nor[c * 3 + 1], nor[c * 3 + 2]);
        ou.push(uv[c * 2], uv[c * 2 + 1]);
      }
      idx.push(i);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(on, 3));
  if (su) out.setAttribute('uv', new THREE.Float32BufferAttribute(ou, 2));
  out.setIndex(idx);
  return out;
}
