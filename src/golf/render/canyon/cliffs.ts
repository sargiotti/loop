// Paredes de las mesetas: el borde del pasto se recorre y baja en estratos de piedra, con bloques que entran y salen y repisas. Los estratos
// están a la misma altura en todo el cañón, así las mesetas se leen como pedazos de una misma montaña. Las de lejos usan lo mismo, más simple.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { clamp, random } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import { VARYING_W } from '../beach/ground';
import { hour } from './light';

export type Loop = { x: number; z: number; y: number }[]; // recorrido cerrado del borde: de x hacia z, el vacío queda afuera
const low = quality.level === 'low';

// Borde de la tierra (campo `land` = 0), siguiendo la grilla celda por celda.
export function rims(hole: Hole, step: number): Loop[] {
  const { nx, nz, x0, z0 } = hole;
  const f = hole.fields.land;
  const next = new Map<number, number>(); // punto de una arista -> el que sigue
  const spot = new Map<number, [number, number]>();
  const id = (i: number, j: number, down: number): number => (j * nx + i) * 2 + down;
  const cut = (i: number, j: number, down: number): number => {
    const k = id(i, j, down);
    if (!spot.has(k)) {
      const [a, b] = [f[j * nx + i], down ? f[(j + 1) * nx + i] : f[j * nx + i + 1]];
      const u = clamp(a / (a - b), 0, 1);
      spot.set(k, down ? [x0 + i, z0 + j + u] : [x0 + i + u, z0 + j]);
    }
    return k;
  };
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const [a, b, c, d] = [f[j * nx + i] <= 0, f[j * nx + i + 1] <= 0, f[(j + 1) * nx + i + 1] <= 0, f[(j + 1) * nx + i] <= 0];
      if (a === b && b === c && c === d) continue;
      const E = [cut.bind(null, i, j, 0), cut.bind(null, i + 1, j, 1), cut.bind(null, i, j + 1, 0), cut.bind(null, i, j, 1)]; // arriba, derecha, abajo, izquierda
      const v = [a, b, c, d];
      // Cada arista donde se sale de la tierra se une con la próxima donde se vuelve a entrar.
      for (let e = 0; e < 4; e++) {
        if (!(v[e] && !v[(e + 1) % 4])) continue;
        for (let g = 1; g < 4; g++) {
          const h = (e + g) % 4;
          if (!v[h] && v[(h + 1) % 4]) {
            next.set(E[e](), E[h]());
            break;
          }
        }
      }
    }
  }
  const out: Loop[] = [];
  while (next.size) {
    const first = next.keys().next().value as number;
    const pts: [number, number][] = [];
    for (let k: number | undefined = first; k !== undefined && next.has(k); ) {
      pts.push(spot.get(k)!);
      const n: number = next.get(k)!;
      next.delete(k);
      k = n;
    }
    if (pts.length < 12) continue;
    // Puntos a distancia pareja
    let total = 0;
    const at = pts.map((p, i) => (i ? (total += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1])) : 0));
    total += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
    const n = Math.max(12, Math.round(total / step));
    let k = 0;
    out.push(Array.from({ length: n }, (_, i) => {
      const s = (i / n) * total;
      while (k < pts.length - 1 && at[k + 1] <= s) k++;
      const [p, q] = [pts[k], pts[(k + 1) % pts.length]];
      const u = (s - at[k]) / ((k + 1 < pts.length ? at[k + 1] : total) - at[k] || 1);
      const [x, z] = [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
      return { x, z, y: hole.top(x, z) };
    }));
  }
  return out;
}

// Alturas donde cambia la piedra, de abajo hacia arriba, y cuánto sobresale cada estrato.
const LAYERS: { y: number; out: number }[] = (() => {
  const r = random(77);
  const list = [];
  for (let y = 1.5, i = 0; y < 170; i++) {
    const hard = i % 3 === 1; // de cada tres, uno duro que hace repisa
    list.push({ y, out: hard ? 0.9 : i % 3 === 0 ? -0.15 : 0.25 });
    y += hard ? 1.6 + r() * 1.2 : 3.4 + r() * 3.8;
  }
  return list;
})();
export const LAYER_TEX = ((): THREE.DataTexture => {
  // Por metro de altura: en qué estrato cae (color) y cuánto falta para la repisa de arriba
  const N = 1024;
  const data = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const y = (i / N) * 170;
    let k = LAYERS.length - 1;
    while (k > 0 && LAYERS[k].y > y) k--;
    const [a, b] = [LAYERS[k].y, LAYERS[k + 1]?.y ?? 170];
    data.set([k % 3, ((k * 7) % 5) / 5, clamp((y - a) / (b - a), 0, 1), b - y], i * 4);
  }
  const t = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.FloatType);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  t.userData.shared = true;
  return t;
})();

export interface Wall { pos: number[]; low: number[]; index: number[] }
export const emptyWall = (): Wall => ({ pos: [], low: [], index: [] });
// `grow`: cuánto se ensancha hacia abajo; `foot`: hasta dónde baja; `block`: puntos por bloque; `rough`: m que entra o sale cada bloque.
export function addWall(w: Wall, loop: Loop, o: { foot: number; grow: number; block: number; rough: number; seed: number; sod: number; scree: number }): void {
  const n = loop.length;
  const r = random(o.seed);
  const face = loop.map((_, i) => {
    const [a, b] = [loop[(i - 2 + n) % n], loop[(i + 2) % n]];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return [(b.z - a.z) / l, -(b.x - a.x) / l]; // hacia el vacío
  });
  // Donde el borde se empina (de una terraza a otra) no cuelga nada: es pared
  const flat = loop.map((_, i) => {
    const [a, b] = [loop[(i - 1 + n) % n], loop[(i + 1) % n]];
    return Math.abs(b.y - a.y) < 0.7 * Math.hypot(b.x - a.x, b.z - a.z);
  });
  const highest = Math.max(...loop.map((p) => p.y));
  const lowest = Math.min(...loop.map((p) => p.y));
  const rings: { y: (i: number) => number; out: (i: number) => number }[] = [];
  const batter = (y: number): number => (o.grow * (highest - y)) / Math.max(20, highest);
  // El pasto asoma apenas sobre la piedra y cae en flecos
  if (o.sod > 0) rings.push({ y: (i) => loop[i].y + 0.03, out: () => -0.12 }, { y: (i) => loop[i].y - 0.12, out: () => 0.34 }, { y: (i) => loop[i].y - 0.75, out: () => 0.3 });
  else rings.push({ y: (i) => loop[i].y, out: () => 0 });
  const inside = LAYERS.map((l, k) => ({ ...l, k })).filter((l) => l.y < lowest - 1.4 && l.y > o.foot).reverse();
  let roof = (i: number): number => loop[i].y - 0.75 * Math.sign(o.sod); // de dónde cuelga el estrato que sigue
  [...inside, { y: o.foot, out: 0.8, k: -1 }].forEach((l, step) => {
    // Bloques: tramos del borde que entran o salen parejo, distintos en cada estrato
    const push = new Float32Array(n);
    for (let i = Math.floor(r() * o.block); i < n + o.block; ) {
      const many = Math.max(2, Math.round(o.block * (0.6 + r() * 0.9)));
      const v = (r() - 0.42) * o.rough;
      for (let j = 0; j < many; j++) push[(i + j) % n] = v - (j === 0 ? 0.35 * o.rough : 0); // la primera arista queda hundida: la junta
      i += many;
    }
    const above = roof;
    const base = l.out + (step === 0 && o.sod ? -0.25 : 0);
    const under = l.k >= 0 ? LAYERS[l.k].out : 0.8;
    const out = (i: number, y: number): number => Math.max(-0.6, base * 0.5 + under * 0.5 + push[i]) + batter(y);
    const chip = Math.min(0.55, 0.22 + 0.12 * o.rough);
    rings.push(
      { y: above, out: (i) => out(i, above(i)) - chip },
      { y: (i) => above(i) - chip, out: (i) => out(i, above(i)) },
      { y: () => l.y, out: (i) => out(i, l.y) + 0.12 },
    );
    roof = () => l.y;
  });
  // Al pie, los escombros que fueron cayendo: la pared se apoya en una falda, no sale parada del suelo
  if (o.scree) {
    const [p1, p2] = [r() * 6.28, r() * 6.28];
    const span = loop.reduce((s, p, i) => s + Math.hypot(p.x - loop[(i + 1) % n].x, p.z - loop[(i + 1) % n].z), 0);
    const [k1, k2] = [Math.max(2, Math.round(span / 34)), Math.max(3, Math.round(span / 13))];
    const cone = Float32Array.from({ length: n }, (_, i) => 1 + 0.30 * Math.sin((i / n) * 6.2832 * k1 + p1) + 0.16 * Math.sin((i / n) * 6.2832 * k2 + p2) + (r() - 0.5) * 0.12);
    const at = batter(o.foot) + 0.9;
    for (const [down, wide] of [[0, 0.5], [0.42, 0.34 * o.scree], [0.76, 0.68 * o.scree], [1, 1.05 * o.scree]]) rings.push({ y: (i) => o.foot * (1 - down) + (cone[i] - 1) * 5 * (1 - down) - 1.6 * down, out: (i) => at + wide * cone[i] });
  }
  const first = w.pos.length / 3;
  rings.forEach((ring, k) => {
    for (let i = 0; i < n; i++) {
      const [y, d] = [ring.y(i), ring.out(i)];
      w.pos.push(loop[i].x + face[i][0] * d, y, loop[i].z + face[i][1] * d);
      w.low.push(o.sod > 0 && flat[i] ? loop[i].y - y : 50);
    }
    if (!k) return;
    for (let i = 0; i < n; i++) {
      const [a, b] = [first + (k - 1) * n + i, first + (k - 1) * n + ((i + 1) % n)];
      w.index.push(a, b, a + n, b, b + n, a + n);
    }
  });
}
// Tapa de una meseta lejana: un abanico desde el medio.
export function addCap(w: Wall, loop: Loop): void {
  const first = w.pos.length / 3;
  const mid = loop.reduce((s, p) => [s[0] + p.x / loop.length, s[1] + p.y / loop.length, s[2] + p.z / loop.length], [0, 0, 0]);
  w.pos.push(...mid);
  w.low.push(-1);
  for (const p of loop) {
    w.pos.push(p.x, p.y, p.z);
    w.low.push(-1);
  }
  for (let i = 0; i < loop.length; i++) w.index.push(first, first + 1 + ((i + 1) % loop.length), first + 1 + i);
}

// Colores de la piedra de una Pista. `snow`: la nieve cubre las repisas y cuelga redonda del borde, en vez del pasto en flecos.
export interface RockLook { snow?: boolean; crack: string; under: string; colors: Record<'cream' | 'orange' | 'rust' | 'deep' | 'sod' | 'sodDark', number> }
const ROCK: RockLook['colors'] = { cream: 0xf6c08c, orange: 0xe58350, rust: 0xc4553f, deep: 0x7a4a86, sod: 0x7cc04a, sodDark: 0x3f8a4c };
const CANYON_ROCK: RockLook = { crack: '0.30, 0.10, 0.16', under: '0.55, 0.42, 0.52', colors: ROCK };
export const SNOW_ROCK: RockLook = { snow: true, crack: '0.12, 0.14, 0.36', under: '0.58, 0.62, 0.86', colors: { cream: 0xb9c6f0, orange: 0x8f9fdc, rust: 0x7484ca, deep: 0x5358a8, sod: 0xf4f8ff, sodDark: 0xa9bcee } };
export function rockMaterial(roca: THREE.Texture, dusk: number, distant: boolean, grain = distant ? 0.018 : 0.075, look = CANYON_ROCK): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, side: distant ? THREE.DoubleSide : THREE.FrontSide });
  mat.customProgramCacheKey = () => `golf-rock-${distant}-${grain}-${!!look.snow}-${look.crack}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uRock: { value: roca }, uLayers: { value: LAYER_TEX }, uGlow: { value: hour('low', dusk) }, ...Object.fromEntries(Object.entries(look.colors).map(([k, c]) => [`c_${k}`, { value: new THREE.Color(c) }])) });
    VARYING_W(sh);
    sh.vertexShader = 'attribute float low_; varying float vLow;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLow = low_;');
    sh.fragmentShader = `varying vec3 vW; varying float vLow; uniform sampler2D uRock, uLayers; uniform vec3 uGlow, ${Object.keys(ROCK).map((k) => `c_${k}`).join(', ')};\n` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 g = normalize(cross(dFdx(vW), dFdy(vW)));
    float across = abs(g.x) > abs(g.z) ? vW.z : vW.x;
    vec2 uv = vec2(across, vW.y) * ${grain};
    vec3 k = texture2D(uRock, uv).rgb;
    float wide = texture2D(uRock, vW.xz * 0.006 + vW.y * 0.004).b;
    vec4 L = texture2D(uLayers, vec2((vW.y - 0.05) / 170.0, 0.5));
    vec3 c = L.r < 0.5 ? c_orange : L.r < 1.5 ? c_cream : c_rust;
    c = mix(c, c_orange, L.r > 1.5 ? 0.30 + 0.35 * L.g : 0.0);
    // Vetas claras a mano alzada dentro de cada estrato
    float vein = vW.y + 0.35 * sin(across * 0.21 + vW.x * 0.05) + (wide - 0.5) * 1.6;
    float line = abs(fract(vein / 2.7 + L.g) - 0.5) * 2.7;
    c = mix(c, c_cream, (1.0 - smoothstep(0.10, 0.17, line)) * 0.55 * step(0.42, fract(sin(floor(vein / 2.7 + L.g) * 41.3) * 91.7)) * (L.r > 0.5 && L.r < 1.5 ? 0.0 : 1.0));
    c *= mix(1.0, k.r * 2.0, 0.62) * mix(0.90, 1.10, wide);
    c = mix(c, vec3(${look.crack}), smoothstep(0.35, 0.7, k.g) * ${distant ? '0.0' : '0.62'});
    c *= 1.0 - 0.34 * exp(-L.a * 1.5) ; // bajo la repisa, sombra
    // Hacia el fondo la piedra se enfría: el cañón se lee hondo
    float sink = 1.0 - smoothstep(${distant ? '0.0, 46.0' : '0.0, 34.0'}, vW.y);
    c = mix(c, c_rust * (0.7 + 0.6 * k.b), smoothstep(0.30, 0.55, g.y) * step(vW.y, 14.0) * 0.8); // la falda de escombros
    c = mix(c, c_deep * (0.75 + 0.5 * k.r), sink * 0.74);
    ${look.snow ? `c = mix(c, mix(c_sodDark, c_sod, smoothstep(0.35, 0.62, g.y)), smoothstep(0.30, 0.38, g.y + (wide - 0.5) * 0.3) * step(0.02, vLow) * smoothstep(0.44, 0.52, texture2D(uRock, vec2(across * 0.011, floor(vW.y / 5.0) * 0.37)).b));` : ''}
    // Pasto que cae en flecos
    float tooth = abs(fract(across * 0.62 + wide * 3.0) - 0.5) * 2.0, tuft = abs(fract(across * 1.7) - 0.5) * 2.0;
    float hem = ${look.snow ? '0.42 + 0.34 * sqrt(1.0 - tooth * tooth * 0.96) + 0.5 * smoothstep(0.80, 1.0, tuft) * step(0.55, wide)' : '0.34 + 0.34 * tooth + 0.14 * tuft'};
    if (vLow < 40.0) {
      float in_ = hem - vLow;
      if (vLow < 0.0) c = mix(c_sod, c_sodDark, 0.25 + 0.5 * wide) * mix(1.0, k.r * 2.0, 0.4);
      else { c = mix(c, c * vec3(${look.under}), smoothstep(-0.55, 0.0, in_) * 0.8); if (in_ > 0.0) c = mix(c_sodDark, c_sod, smoothstep(0.02, 0.34, in_)) * mix(0.9, 1.1, tuft); }
    }
    diffuseColor.rgb = c;
  }`);
  };
  return mat;
}
export function wallMesh(w: Wall, mat: THREE.Material, name: string): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(w.pos, 3));
  g.setAttribute('low_', new THREE.Float32BufferAttribute(w.low, 1));
  g.setIndex(w.index);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.name = name;
  return m;
}

export function cliffs(hole: Hole, roca: THREE.Texture, dusk: number, look?: RockLook): THREE.Mesh {
  const w = emptyWall();
  const step = low ? 1.9 : 1.15;
  rims(hole, step).forEach((loop, i) => addWall(w, loop, { foot: 8, grow: 5, block: Math.round(6.5 / step), rough: 1.5, seed: hole.def.seed + i * 13, sod: 1, scree: 12 }));
  const m = wallMesh(w, rockMaterial(roca, dusk, false, undefined, look), 'paredes');
  m.receiveShadow = true;
  m.castShadow = !low;
  return m;
}

export interface Butte { x: number; z: number; r: number; h: number; long?: number; turn?: number } // metros del mundo
// La forma de cada meseta sale de dónde está: así se puede saber por dónde pasa su borde antes de dibujarla.
const waves = (b: Butte): number[] => [12.9, 37.7, 71.3].map((k) => (((Math.sin(b.x * 0.129 * k + b.z * 0.071 * k) * 4375.85) % 1) + 1) * 3.1416);
const reach = (b: Butte, a: number, [p1, p2, p3]: readonly number[]): number => b.r * (1 + 0.16 * Math.sin(a * 2 + p1) + 0.1 * Math.sin(a * 3 + p2) + 0.06 * Math.sin(a * 7 + p3));
export function rim(b: Butte, dx: number, dz: number): number { // m del centro al borde, yendo hacia (dx, dz)
  const [c, s, l] = [Math.cos(b.turn ?? 0), Math.sin(b.turn ?? 0), Math.hypot(dx, dz) || 1];
  const [u, v] = [(dx * c + dz * s) / l, (-dx * s + dz * c) / l];
  const a = Math.atan2(v, u / (b.long ?? 1));
  return Math.hypot(Math.cos(a) * (b.long ?? 1), Math.sin(a)) * reach(b, a, waves(b));
}
const growOf = (b: Butte): number => 0.16 * b.r + 4;
export const batterOf = (b: Butte, y: number): number => (growOf(b) * (b.h - y)) / Math.max(20, b.h) + 1; // cuánto se ensancha la pared a esa altura
// Mesetas del fondo: contornos irregulares, más angostas arriba.
export function buttes(list: readonly Butte[], roca: THREE.Texture, dusk: number, seed: number, look?: RockLook): THREE.Mesh {
  const w = emptyWall();
  list.forEach((b, i) => {
    const n = Math.round(clamp(b.r * 0.9, 18, low ? 34 : 60));
    const p = waves(b);
    const [c, s] = [Math.cos(b.turn ?? 0), Math.sin(b.turn ?? 0)];
    const loop: Loop = Array.from({ length: n }, (_, k) => {
      const a = (k / n) * Math.PI * 2;
      const q = reach(b, a, p);
      const [u, v] = [Math.cos(a) * q * (b.long ?? 1), Math.sin(a) * q];
      return { x: b.x + u * c - v * s, z: b.z + u * s + v * c, y: b.h + 0.9 * Math.sin(a * 2 + p[1]) };
    });
    addCap(w, loop);
    addWall(w, loop, { foot: b.h > 20 ? 9 : -1, grow: growOf(b), block: 3, rough: Math.min(5, 0.07 * b.r + 1.2), seed: seed + i * 7, sod: 0, scree: b.h > 20 ? 0.12 * b.r + 9 : 0 });
  });
  const m = wallMesh(w, rockMaterial(roca, dusk, true, undefined, look), 'lejanas');
  m.userData.noInk = false;
  return m;
}
