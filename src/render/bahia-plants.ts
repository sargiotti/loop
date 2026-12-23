import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paintGeometry } from './baked-model';
import { rng } from './scenery';

// Plantas, rocas y bichos de Bahía Coral hechos por código (M-00). Una geometría por pieza, con el mismo formato que los
// modelos de Sculta (`live`: brilla, se mueve, sillares), así comparten `liveMaterial`. Todas nacen en y = 0.

type Kind = [glow: number, move: number, stone: number];
const STILL: Kind = [0, 0, 0];
const MOVE: Kind = [0, 1, 0];

function part(geo: THREE.BufferGeometry, color: number, kind: Kind = STILL): THREE.BufferGeometry {
  const g = paintGeometry(geo.index ? geo.toNonIndexed() : geo, new THREE.Color(color));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  const live = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < live.length; i += 3) live.set(kind, i);
  g.setAttribute('live', new THREE.BufferAttribute(live, 3));
  return g;
}
const join = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = mergeGeometries(parts);
  g.computeBoundingSphere();
  return g;
};
// Tiras sueltas de triángulos de cara plana.
function faces(pos: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

interface Leaf { a: number; len: number; up: number; drop: number; w: number; seg: number; y: number; x?: number; z?: number; jag?: number }
// Hoja con nervadura: sale de (x, y, z) hacia el ángulo `a`, sube `up` y cae `drop`; dos caras en V, con borde dentado.
function leaf(o: Leaf): number[] {
  const { a, len, up, drop, w, seg, y, x = 0, z = 0, jag = 0.35 } = o;
  const [ca, sa] = [Math.cos(a), Math.sin(a)];
  const at = (t: number, side: number, fold: number): number[] => {
    const r = len * (t - 0.12 * t * t * (drop > up ? 1 : 0));
    const h = y + up * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.5) - drop * t * t - fold;
    return [x + ca * r - sa * side, h, z + sa * r + ca * side];
  };
  const out: number[] = [];
  const prof = (t: number): number => w * Math.sin(Math.PI * Math.min(1, 0.1 + 0.9 * t) ** 0.8);
  for (let i = 0; i < seg; i++) {
    const t0 = i / seg;
    const t1 = (i + 1) / seg;
    const w0 = prof(t0) * (1 - jag);
    const w1 = i === seg - 1 ? 0 : prof(t1);
    const w1in = w1 * (1 - jag);
    for (const s of [1, -1]) {
      const c0 = at(t0, 0, 0);
      const c1 = at(t1, 0, 0);
      const e0 = at(t0, s * w0, w0 * 0.45);
      const e1 = at(t1 + (jag ? 0.03 : 0), s * w1, w1 * 0.45);
      const e2 = at(t1, s * w1in, w1in * 0.45);
      if (s > 0) out.push(...c0, ...e0, ...e1, ...c0, ...e1, ...c1);
      else out.push(...c0, ...e1, ...e0, ...c0, ...c1, ...e1);
      void e2;
    }
  }
  return out;
}

export interface Palm { near: THREE.BufferGeometry; far: THREE.BufferGeometry }
// Palmera: tronco curvo con anillos y corona de hojas arqueadas. `lean`: cuánto se corre la copa (hacia +X).
export function palm(seed: number, height: number, lean: number): Palm {
  const make = (far: boolean): THREE.BufferGeometry => {
    const r = rng(seed);
    const rings = far ? 3 : 6;
    const sides = far ? 4 : 6;
    const spine = (t: number): [number, number] => [lean * t * t, height * t];
    const trunk: number[][] = [[], []];
    for (let i = 0; i < rings; i++) {
      const [x0, y0] = spine(i / rings);
      const [x1, y1] = spine((i + 1) / rings);
      const rad = (t: number): number => 0.36 - 0.17 * t + 0.22 * Math.max(0, 0.12 - t) * 5;
      const [ra, rb] = [rad(i / rings), rad((i + 1) / rings) + (far ? 0 : 0.05)];
      for (let k = 0; k < sides; k++) {
        const [a, b] = [(k / sides) * Math.PI * 2, ((k + 1) / sides) * Math.PI * 2];
        const p = (x: number, y: number, q: number, w: number): number[] => [x + Math.cos(w) * q, y, Math.sin(w) * q];
        const y0b = i === 0 ? -1.2 : y0;
        trunk[i % 2].push(...p(x0, y0b, ra, a), ...p(x1, y1, rb, a), ...p(x1, y1, rb, b), ...p(x0, y0b, ra, a), ...p(x1, y1, rb, b), ...p(x0, y0b, ra, b));
      }
    }
    const parts = [part(faces(trunk[0]), 0xc08d58), part(faces(trunk[1]), 0xa67446)];
    const n = far ? 7 : 10;
    const tones: number[][] = [[], [], []];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r() * 0.35;
      const low = i % 2;
      tones[i % 3].push(...leaf({ a, x: lean, y: height - 0.05, len: 4.3 + r() * 0.9 - low * 0.5, up: low ? 0.5 : 1.7, drop: low ? 2.9 : 2.5 + r() * 0.5, w: 0.78, seg: far ? 3 : 5, jag: far ? 0 : 0.42 }));
    }
    [0x2f8f2a, 0x4aa82e, 0x237a30].forEach((c, i) => parts.push(part(faces(tones[i]), c, MOVE)));
    if (!far) {
      for (let i = 0; i < 3; i++) {
        const a = i * 2.1 + seed;
        parts.push(part(new THREE.IcosahedronGeometry(0.28, 0).translate(lean + Math.cos(a) * 0.36, height - 0.35, Math.sin(a) * 0.36), 0x6b4322));
      }
    }
    return join(parts);
  };
  return { near: make(false), far: make(true) };
}

// Mata de hojas grandes (platanera), helecho o pasto, según las medidas.
function tuft(seed: number, n: number, colors: number[], o: { len: number; up: number; drop: number; w: number; seg: number; jag?: number }): THREE.BufferGeometry {
  const r = rng(seed);
  const by = colors.map(() => [] as number[]);
  for (let i = 0; i < n; i++) {
    const k = 0.75 + 0.5 * r();
    by[i % colors.length].push(...leaf({ a: (i / n) * Math.PI * 2 + r() * 0.5, y: -0.1, len: o.len * k, up: o.up * (0.8 + 0.4 * r()), drop: o.drop * k, w: o.w, seg: o.seg, jag: o.jag ?? 0 }));
  }
  return join(by.filter((p) => p.length).map((p, i) => part(faces(p), colors[i], MOVE)));
}

// Bola irregular con normales suaves: follaje o piedra.
function blob(seed: number, rad: number, x: number, y: number, z: number, sy: number, detail: number, rough: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + rough * (Math.sin(v.x * 3.1 + seed) * Math.sin(v.y * 3.7 + seed * 1.7) + 0.6 * Math.sin(v.z * 5.3 - seed * 0.9));
    p.setXYZ(i, x + v.x * rad * k, y + v.y * rad * k * sy, z + v.z * rad * k);
  }
  return g;
}

export function bush(seed: number, flower = 0): THREE.BufferGeometry {
  const r = rng(seed);
  const parts = [
    part(blob(seed, 1.0, 0, 0.55, 0, 0.8, 1, 0.14), 0x2c7a2b, MOVE),
    part(blob(seed + 1, 0.75, 0.85, 0.42, 0.25, 0.8, 1, 0.16), 0x3f9a30, MOVE),
    part(blob(seed + 2, 0.7, -0.7, 0.4, 0.4, 0.8, 1, 0.16), 0x2f8a34, MOVE),
  ];
  if (flower) {
    const pos: number[] = [];
    for (let i = 0; i < 16; i++) {
      const a = r() * Math.PI * 2;
      const e = 0.25 + r() * 1.1;
      const [x, y, z] = [Math.cos(a) * Math.cos(e) * 1.15, 0.55 + Math.sin(e) * 0.88, Math.sin(a) * Math.cos(e) * 1.15];
      const up = new THREE.Vector3(x, y - 0.3, z).normalize();
      const u = new THREE.Vector3(up.z, 0, -up.x).normalize();
      const w = new THREE.Vector3().crossVectors(up, u);
      for (let k = 0; k < 5; k++) { // cinco pétalos
        const p = (ang: number, q: number, h: number): number[] => [x + (u.x * Math.cos(ang) + w.x * Math.sin(ang)) * q + up.x * h, y + (u.y * Math.cos(ang) + w.y * Math.sin(ang)) * q + up.y * h, z + (u.z * Math.cos(ang) + w.z * Math.sin(ang)) * q + up.z * h];
        const b = (k / 5) * Math.PI * 2;
        pos.push(...p(b, 0.02, 0.02), ...p(b - 0.5, 0.2, 0.1), ...p(b + 0.5, 0.2, 0.1));
      }
    }
    parts.push(part(faces(pos), flower, MOVE));
  }
  return join(parts);
}

// Árbol de selva de copa redonda.
export function tree(seed: number, far = false): THREE.BufferGeometry {
  const r = rng(seed);
  const d = far ? 0 : 1;
  const parts = [part(new THREE.CylinderGeometry(0.28, 0.5, 6.2, 6, 1, true).translate(0, 2.1, 0), 0x6d4526)];
  const tones = [0x2a7a2c, 0x3d9430, 0x55aa34];
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + r();
    const q = i ? 1.5 + r() * 0.6 : 0;
    parts.push(part(blob(seed + i, i ? 1.7 : 2.4, Math.cos(a) * q, 5.8 + (i ? r() * 1.5 : 0.9), Math.sin(a) * q, 0.72, d, 0.13), tones[i % 3], MOVE));
  }
  return join(parts);
}

export function rock(seed: number, detail = 1): THREE.BufferGeometry {
  const g = blob(seed, 1, 0, 0.25, 0, 0.75, detail, 0.24);
  const flat = g.index ? g.toNonIndexed() : g;
  flat.computeVertexNormals();
  return join([part(flat, 0xb08a62), part(new THREE.IcosahedronGeometry(0.42, 1).scale(1.5, 0.35, 1.2).translate(-0.1, 0.92, 0.1), 0x5d9a35)]);
}

export const banana = (seed: number): THREE.BufferGeometry => tuft(seed, 8, [0x3a9a30, 0x5bb83a, 0x2b8436], { len: 2.7, up: 3.1, drop: 1.9, w: 0.62, seg: 5, jag: 0.12 });
export const fern = (seed: number): THREE.BufferGeometry => tuft(seed, 9, [0x2f8c33, 0x4ba637], { len: 1.7, up: 1.1, drop: 1.1, w: 0.26, seg: 4, jag: 0.45 });
export const grass = (seed: number): THREE.BufferGeometry => tuft(seed, 9, [0x7fae3c, 0x5f9a35], { len: 0.75, up: 1.0, drop: 0.35, w: 0.09, seg: 2 });

// Peñón de mar: columna de caliza en capas, con copete verde. Alto ~1 y radio ~1: se escala al ponerlo.
export function stack(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const layers: { y: number; q: number }[] = [];
  const n = 12;
  for (let i = 0; i <= n; i++) layers.push({ y: i / n, q: (1 - 0.42 * (i / n) ** 1.3) * (0.92 + 0.13 * r()) * (i === 1 ? 0.86 : i % 3 === 2 ? 1.06 : 1) });
  const sides = 18;
  const wob = Array.from({ length: sides }, () => 0.86 + 0.26 * r());
  const pt = (i: number, k: number): number[] => {
    const a = ((k % sides) / sides) * Math.PI * 2;
    const q = layers[i].q * (wob[k % sides] + 0.07 * Math.sin(i * 0.9 + k * 1.3));
    return [Math.cos(a) * q, layers[i].y, Math.sin(a) * q];
  };
  const tones: number[][] = [[], [], []];
  for (let i = 0; i < n; i++) for (let k = 0; k < sides; k++) tones[i > n - 5 && Math.sin(k * 1.9 + seed) > (n - i) * 0.32 - 0.6 ? 2 : i % 2].push(...pt(i, k), ...pt(i + 1, k), ...pt(i + 1, k + 1), ...pt(i, k), ...pt(i + 1, k + 1), ...pt(i, k + 1));
  const top: number[] = [];
  const cap = (k: number, q: number, y: number): number[] => {
    const p = pt(n, k);
    return [p[0] * q, y, p[2] * q];
  };
  for (let k = 0; k < sides; k++) {
    top.push(...cap(k, 1.18, 0.93), ...cap(k, 1.12, 1.02), ...cap(k + 1, 1.12, 1.02), ...cap(k, 1.18, 0.93), ...cap(k + 1, 1.12, 1.02), ...cap(k + 1, 1.18, 0.93));
    top.push(...cap(k, 1.12, 1.02), 0, 1.13, 0, ...cap(k + 1, 1.12, 1.02));
  }
  return join([part(faces(tones[0]), 0xd6bf9e), part(faces(tones[1]), 0xc4ab88), part(faces(tones[2]), 0x5f9c3c), part(faces(top), 0x4c9c33)]);
}

export function buoy(): THREE.BufferGeometry {
  return join([
    part(new THREE.CylinderGeometry(0.75, 0.55, 0.7, 10), 0xf04a36),
    part(new THREE.CylinderGeometry(0.22, 0.6, 1.5, 8).translate(0, 1.1, 0), 0xfff3dc),
    part(new THREE.CylinderGeometry(0.34, 0.42, 0.4, 8).translate(0, 1.15, 0), 0xf04a36),
    part(new THREE.SphereGeometry(0.24, 8, 6).translate(0, 2.0, 0), 0xffc93a, [1, 0, 0]),
  ]);
}

// Gaviota planeando hacia -Z, con 2,4 m de punta a punta. Las alas llevan `live.y`.
export function gull(): THREE.BufferGeometry {
  const wing: number[] = [];
  const tip: number[] = [];
  for (const s of [1, -1]) {
    const tri = (o: number[], a: number[], b: number[], c: number[]): void => void o.push(...a, ...(s > 0 ? b : c), ...(s > 0 ? c : b));
    const p = (x: number, y: number, z: number): number[] => [s * x, y, z];
    tri(wing, p(0.1, 0.06, -0.25), p(0.1, 0.06, 0.18), p(0.7, 0.2, -0.32));
    tri(wing, p(0.7, 0.2, -0.32), p(0.1, 0.06, 0.18), p(0.7, 0.2, 0.02));
    tri(tip, p(0.7, 0.2, -0.32), p(0.7, 0.2, 0.02), p(1.25, 0.1, 0.12));
  }
  return join([
    part(new THREE.SphereGeometry(0.16, 7, 5).scale(1, 0.9, 2.6), 0xfffaf0),
    part(new THREE.ConeGeometry(0.05, 0.2, 5).rotateX(-Math.PI / 2).translate(0, 0, -0.5), 0xffa62e),
    part(faces(wing), 0xf6f7f5, MOVE), part(faces(tip), 0x5a6a78, MOVE),
  ]);
}

// Flecha de curva: dos tablones con un chevrón que apunta a la derecha de quien la mira de frente (cara a -Z).
export function curveSign(dir: number): THREE.BufferGeometry {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const shape = new THREE.Shape();
  [[-0.55, -0.6], [0.05, 0], [-0.55, 0.6], [0.0, 0.6], [0.6, 0], [0.0, -0.6]].forEach(([x, y], i) => (i ? shape.lineTo(-x * dir, y) : shape.moveTo(-x * dir, y)));
  const chev = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false }).translate(0, 0, -0.2);
  return join([
    part(box(2.9, 0.72, 0.16, 0, 2.05, 0), 0xc98a4b), part(box(2.8, 0.72, 0.16, 0.03, 1.28, 0), 0xb87a40),
    part(box(0.2, 7, 0.2, -1.0, -1.0, 0.14), 0x6d4526), part(box(0.2, 7, 0.2, 1.0, -1.0, 0.14), 0x6d4526),
    part(chev.clone().translate(0.62, 1.66, 0), 0x12b6c4), part(chev.translate(-0.62, 1.66, 0), 0x12b6c4),
  ]);
}
