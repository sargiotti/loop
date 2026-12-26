// Islas que flotan: la del Hoyo (borde de pasto, pared corta y panza de roca que cuelga) y las de alrededor, más simples.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { random } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import { emptyWall, rim, rims, rockMaterial, wallMesh } from '../canyon/cliffs';
import type { Butte, RockLook, Wall } from '../canyon/cliffs';

const low = quality.level === 'low';
export const SKY_ROCK: RockLook = { crack: '0.34, 0.18, 0.28', under: '0.62, 0.52, 0.62', colors: { cream: 0xfbeccb, orange: 0xe9cfa6, rust: 0xcda88c, deep: 0xb4c0ea, sod: 0x7ccb52, sodDark: 0x3f9a52 } };
export const LIP = 6.5; // m de pared derecha antes de que la roca se meta hacia adentro

// Loma suave y sin azar: la panza no es un cono perfecto.
const wobble = (x: number, z: number): number => 0.5 * Math.sin(x * 0.11 + 1.3 * Math.sin(z * 0.07)) + 0.32 * Math.sin(z * 0.17 + x * 0.05 + 2) + 0.18 * Math.sin(x * 0.37 + z * 0.31);

export function island(hole: Hole, roca: THREE.Texture): THREE.Mesh {
  const w = emptyWall();
  const step = low ? 1.9 : 1.15;
  rims(hole, step).forEach((loop, k) => {
    const n = loop.length;
    const r = random(hole.def.seed + k * 13);
    const face = loop.map((_, i) => {
      const [a, b] = [loop[(i - 2 + n) % n], loop[(i + 2) % n]];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return [(b.z - a.z) / l, -(b.x - a.x) / l]; // hacia el vacío
    });
    const chunk = (many: number, rough: number): Float32Array => {
      const out = new Float32Array(n);
      for (let i = Math.floor(r() * many); i < n + many; ) {
        const [wide, v] = [Math.max(2, Math.round(many * (0.6 + r() * 0.9))), (r() - 0.4) * rough];
        for (let j = 0; j < wide; j++) out[(i + j) % n] = v - (j ? 0 : 0.4 * rough);
        i += wide;
      }
      return out;
    };
    const [p1, p2] = [chunk(Math.round(6 / step), 1.3), chunk(Math.round(8 / step), 1.8)];
    const foot = loop.map((p) => Math.min(p.y, hole.base(p.x, p.z)) - LIP);
    // Altura (0 arriba, 1 al pie) y cuánto sale
    const rings: [y: (i: number) => number, out: (i: number) => number][] = [
      [(i) => loop[i].y + 0.03, () => -0.12], [(i) => loop[i].y - 0.12, () => 0.34], [(i) => loop[i].y - 0.75, () => 0.3], [(i) => loop[i].y - 0.8, () => -0.2],
      ...([[0.2, p1, 0.35], [0.46, p1, 0.25], [0.5, p2, -0.25], [0.8, p2, -0.35], [1.02, p2, -1.5]] as const).map(([u, p, o]): [(i: number) => number, (i: number) => number] => [(i) => loop[i].y - 0.8 + (foot[i] - loop[i].y + 0.8) * u, (i) => o + p[i]]),
    ];
    const first = w.pos.length / 3;
    rings.forEach(([y, out], q) => {
      for (let i = 0; i < n; i++) {
        w.pos.push(loop[i].x + face[i][0] * out(i), y(i), loop[i].z + face[i][1] * out(i));
        w.low.push(loop[i].y - y(i));
      }
      if (q) for (let i = 0; i < n; i++) {
        const [a, b] = [first + (q - 1) * n + i, first + (q - 1) * n + ((i + 1) % n)];
        w.index.push(a, b, a + n, b, b + n, a + n);
      }
    });
  });
  // La panza: una grilla que cuelga más cuanto más adentro; los puntos de afuera se corren hasta el borde
  const cell = low ? 5 : 3;
  const [ni, nj] = [Math.ceil(hole.nx / cell), Math.ceil(hole.nz / cell)];
  const first = w.pos.length / 3;
  const inside: boolean[] = [];
  for (let j = 0; j <= nj; j++) {
    for (let i = 0; i <= ni; i++) {
      let [x, z] = [hole.x0 + Math.min(hole.nx - 1, i * cell), hole.z0 + Math.min(hole.nz - 1, j * cell)];
      let land = hole.field('land', x, z);
      inside.push(land < 0);
      if (land > 0 && land < cell * 1.6) {
        const [gx, gz] = [hole.field('land', x + 1, z) - hole.field('land', x - 1, z), hole.field('land', x, z + 1) - hole.field('land', x, z - 1)];
        const l = Math.hypot(gx, gz) || 1;
        [x, z] = [x - (gx / l) * (land + 0.8), z - (gz / l) * (land + 0.8)];
        land = 0;
      }
      const d = Math.max(0, -land);
      const deep = Math.min(48, 0.86 * d ** 1.06) * (1 + 0.34 * wobble(x, z)) + Math.min(1, d / 8) * 3.4 * wobble(x * 2.7, z * 2.7);
      w.pos.push(x, hole.base(x, z) - LIP + 0.4 - Math.max(0, deep), z);
      w.low.push(50);
    }
  }
  for (let j = 0; j < nj; j++) {
    for (let i = 0; i < ni; i++) {
      const a = j * (ni + 1) + i;
      if (!(inside[a] || inside[a + 1] || inside[a + ni + 1] || inside[a + ni + 2])) continue;
      const f = first + a;
      w.index.push(f, f + 1, f + ni + 1, f + 1, f + ni + 2, f + ni + 1);
    }
  }
  const mat = rockMaterial(roca, 0, false, undefined, SKY_ROCK);
  mat.side = THREE.DoubleSide;
  const m = wallMesh(w, mat, 'isla');
  m.receiveShadow = true;
  m.castShadow = !low;
  return m;
}

export interface Floater extends Butte { deep: number; hill: number } // `h`: altura del borde, `hill`: cuánto sube el medio, `deep`: cuánto cuelga
// Altura del suelo de una isla del fondo.
export function crest(b: Floater, x: number, z: number): number {
  const [dx, dz] = [x - b.x, z - b.z];
  const f = Math.min(1, Math.hypot(dx, dz) / rim(b, dx, dz));
  return b.h + b.hill * (1 - f * f) * (1 + 0.35 * wobble(x * 1.6, z * 1.6));
}
export function floaters(list: readonly Floater[], roca: THREE.Texture, seed: number): THREE.Mesh {
  const w: Wall = emptyWall();
  list.forEach((b, k) => {
    const n = Math.round(Math.max(16, Math.min(low ? 26 : 48, b.r * 0.9)));
    const r = random(seed + k * 7);
    const edge = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * 6.28319;
      return [Math.cos(a), Math.sin(a), rim(b, Math.cos(a), Math.sin(a)), r() - 0.5];
    });
    const first = w.pos.length / 3;
    w.pos.push(b.x, crest(b, b.x, b.z), b.z);
    w.low.push(-1);
    // Pasto, borde, pared y panza: fracción del radio, altura y si es pasto
    const wall = Math.min(9, 3 + b.r * 0.1);
    const rings: [f: number, y: (x: number, z: number, j: number) => number, low: number][] = [
      [0.4, (x, z) => crest(b, x, z), -1], [0.74, (x, z) => crest(b, x, z), -1], [1, () => b.h, 0], [1.012, () => b.h - 0.7, 0.7], [0.985, () => b.h - 0.75, 50],
      [1, (_x, _z, j) => b.h - wall * (0.55 + 0.5 * j), 50], [0.93, (_x, _z, j) => b.h - wall * (0.62 + 0.5 * j), 50], [0.86, (_x, _z, j) => b.h - wall - b.deep * (0.10 + 0.10 * j), 50],
      [0.62, (_x, _z, j) => b.h - wall - b.deep * (0.34 + 0.22 * j), 50], [0.36, (_x, _z, j) => b.h - wall - b.deep * (0.62 + 0.22 * j), 50], [0.13, (_x, _z, j) => b.h - wall - b.deep * (0.88 + 0.2 * j), 50], [0, () => b.h - wall - b.deep, 50],
    ];
    rings.forEach(([f, y, l], q) => {
      edge.forEach(([c, s, e, j], i) => {
        const d = e * f * (q > 5 && f ? 1 + 0.16 * (((i * 7 + q * 3) % 5) / 4 - 0.5) : 1);
        const [x, z] = [b.x + c * d, b.z + s * d];
        w.pos.push(x, y(x, z, j), z);
        w.low.push(l);
      });
      for (let i = 0; i < n; i++) {
        const [a, d] = [first + 1 + q * n + i, first + 1 + q * n + ((i + 1) % n)];
        if (!q) w.index.push(first, d, a);
        else w.index.push(a - n, d - n, a, d - n, d, a);
      }
    });
  });
  const m = wallMesh(w, rockMaterial(roca, 0, true, undefined, SKY_ROCK), 'islas lejanas');
  m.receiveShadow = true;
  return m;
}
