// Lo que los dioses tendieron entre las islas, armado por código a partir del recorrido que usa la simulación: puentes de piedra clara con pasto arriba,
// el acueducto con sus arcos y los ríos de nube que vuelan solos.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { random, smoothPath, YARD } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import { air } from '../beach/kit';
import type { Kit } from '../beach/kit';
import { ribbon } from '../beach/water';
import { cloudInk, type Puff } from './clouds';

const low = quality.level === 'low';
type Point = { x: number; y: number; z: number };
const [STONE, GOLD, GRASS, IVY] = [0, 1, 2, 3]; // IVY: sillares con enredadera; la altura se cuenta desde arriba
interface Shell { pos: number[]; uv: number[]; kind: number[]; index: number[] }
type Rail = (i: number) => readonly [side: number, y: number]; // m hacia la derecha del recorrido y altura

// Una cara larga entre dos rieles. Cada una con sus vértices: los cantos quedan vivos.
function strip(w: Shell, line: Line, a: Rail, b: Rail, kind: number): void {
  const first = w.kind.length;
  line.pts.forEach((p, i) => {
    const [q, r] = [a(i), b(i)];
    const wide = Math.hypot(r[0] - q[0], r[1] - q[1]);
    for (const [[side, y], v] of [[q, 0], [r, wide]] as const) {
      w.pos.push(p.x + line.nx[i] * side, y, p.z + line.nz[i] * side);
      w.uv.push(line.s[i], kind === STONE ? y : v);
      w.kind.push(kind);
    }
    if (i) w.index.push(first + i * 2 - 2, first + i * 2, first + i * 2 - 1, first + i * 2 - 1, first + i * 2, first + i * 2 + 1);
  });
}
function cap(w: Shell, line: Line, i: number, ring: readonly (readonly [number, number])[], kind: number): void {
  const first = w.kind.length;
  for (const [side, y] of ring) {
    w.pos.push(line.pts[i].x + line.nx[i] * side, y, line.pts[i].z + line.nz[i] * side);
    w.uv.push(side, y);
    w.kind.push(kind);
  }
  for (let k = 2; k < ring.length; k++) w.index.push(...(i ? [first, first + k, first + k - 1] : [first, first + k - 1, first + k]));
}
interface Line { pts: Point[]; nx: number[]; nz: number[]; s: number[] }
function lineOf(path: readonly Point[], every: number): Line {
  const pts: Point[] = [path[0]];
  let run = 0;
  for (let i = 1; i < path.length; i++) {
    run += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    if (run < every && i < path.length - 1) continue;
    pts.push(path[i]);
    run = 0;
  }
  const line: Line = { pts, nx: [], nz: [], s: [] };
  let s = 0;
  pts.forEach((p, i) => {
    const [a, b] = [pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    if (i) s += Math.hypot(p.x - a.x, p.z - a.z);
    line.nx.push(-(b.z - a.z) / l);
    line.nz.push((b.x - a.x) / l);
    line.s.push(s);
  });
  return line;
}
// Cuánto cuelga la piedra: poco en el medio y mucho en los apoyos, con forma de arco.
function arches(line: Line, feet: readonly number[], thin: number): number[] {
  return line.s.map((s) => {
    const before = feet.filter((f) => f <= s).at(-1);
    const after = feet.find((f) => f >= s);
    const reach = before !== undefined && after !== undefined ? Math.max(1, (after - before) / 2) : before !== undefined ? line.s[line.s.length - 1] - before : after!;
    const d = Math.min(before === undefined ? Infinity : s - before, after === undefined ? Infinity : after - s);
    const u = 1 - Math.min(1, Math.max(0, d - 1.2) / Math.max(1, reach - 1.2));
    return thin + Math.min(8.5, reach * 0.62) * (1 - Math.sqrt(1 - u * u));
  });
}

function material(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'golf-sky-masonry';
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float kind_; varying vec3 vU; varying float vY;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvU = vec3(uv, kind_); vY = normal.y;');
    sh.fragmentShader = 'varying vec3 vU; varying float vY;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { vec2 q = vec2(vU.x / 1.9, vU.y / 0.92); q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 id = floor(q), f = fract(q), w = fwidth(q) * 1.1 + vec2(0.022, 0.045);
    float h = fract(sin(dot(id, vec2(12.99, 78.23))) * 43758.5), near = 1.0 - smoothstep(0.25, 0.7, max(w.x, w.y));
    float joint = 1.0 - smoothstep(0.0, w.x, min(f.x, 1.0 - f.x)) * smoothstep(0.0, w.y, min(f.y, 1.0 - f.y));
    vec3 c = mix(vec3(1.0, 0.88, 0.70), vec3(1.12, 1.02, 0.84), h); c = mix(c, vec3(0.84, 0.71, 0.62), step(0.88, h) * near);
    c = mix(c, vec3(0.30, 0.18, 0.28), joint * near * 0.62);
    if (vU.z > 2.5) { float hang = 0.5 + 0.5 * sin(vU.x * 0.31 + 1.3 * sin(vU.x * 0.13)); vec2 l = vec2(vU.x, vU.y * 1.25) * 2.3; l.x += 0.5 * mod(floor(l.y), 2.0); vec2 li = floor(l), lf = fract(l) - 0.5; float lh = fract(sin(dot(li, vec2(41.7, 17.3))) * 43758.5), leaf = lh;
      float ivy = smoothstep(-0.08, 0.08, hang * hang * 6.5 - 1.1 - vU.y + 0.8 * leaf); vec3 green = mix(vec3(0.20, 0.52, 0.22), vec3(0.46, 0.78, 0.30), floor(lh * 3.0) * 0.5); green = mix(green, vec3(0.07, 0.24, 0.15), smoothstep(0.30, 0.46, length(lf * vec2(1.0, 0.95) + vec2(0.0, 0.08))) * near * 0.8); c = mix(c, green, ivy);
      float band = abs(vU.y - 1.55); c = mix(c, vec3(0.98, 0.66, 0.18), (1.0 - smoothstep(0.16, 0.19 + fwidth(vU.y), band)) * (1.0 - ivy)); }
    else if (vU.z > 1.5) { float band = step(0.5, fract(vU.x / 7.0)); c = mix(vec3(0.33, 0.72, 0.19), vec3(0.42, 0.79, 0.24), band); }
    else if (vU.z > 0.5) { float seam = abs(fract(vU.x / 3.2) - 0.5) * 3.2; c = mix(vec3(0.94, 0.52, 0.09), vec3(1.0, 0.70, 0.19), step(0.0, sin(vU.x * 2.1 + vU.y * 3.0))); c = mix(c, vec3(0.42, 0.17, 0.10), (1.0 - smoothstep(0.03, 0.03 + fwidth(vU.x) * 1.2, seam)) * 0.7); }
    diffuseColor.rgb = c; }`);
  };
  return mat;
}
// Río de nube: leche celeste y blanca que corre. `u` de lado a lado, `v` a lo largo, en metros.
export function milk(kit: Kit): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'golf-sky-milk';
  mat.userData.inkNormal = cloudInk.still;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: air.time, uFoam: { value: kit.foam } });
    sh.vertexShader = 'attribute float half_; varying vec3 vF;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvF = vec3(uv, half_);');
    sh.fragmentShader = 'varying vec3 vF; uniform float uTime; uniform sampler2D uFoam;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { float s = vF.y - uTime * 6.5, side = vF.z - abs(vF.x);
    float puff = texture2D(uFoam, vec2(vF.x * 0.060, s * 0.026)).b, curl = texture2D(uFoam, vec2(vF.x * 0.15, s * 0.050) + 0.3).b;
    vec3 c = mix(vec3(0.46, 0.72, 1.0), vec3(1.0, 1.02, 1.05), smoothstep(0.38, 0.58, puff * 0.6 + curl * 0.4 + 0.12 * smoothstep(1.4, 0.0, side)));
    float run = abs(fract(s / 5.2 + (puff - 0.5) * 1.6) - 0.5);
    c = mix(c, vec3(0.34, 0.62, 0.98), (1.0 - smoothstep(0.04, 0.13, run)) * smoothstep(0.40, 0.60, curl) * 0.7);
    diffuseColor.rgb = mix(c, vec3(1.05), 1.0 - smoothstep(0.05, 0.55, side)); }`);
  };
  return mat;
}

// Todo lo tendido en un Hoyo. `puffs`: los copetes que se juntan con las demás nubes.
export function bridges(hole: Hole, kit: Kit): { group: THREE.Group; edge: Puff[]; belly: Puff[] } {
  const group = new THREE.Group();
  const [edge, belly]: Puff[][] = [[], []];
  const w: Shell = { pos: [], uv: [], kind: [], index: [] };
  const r = random(hole.def.seed + 29);
  const step = low ? 1.7 : 1.1;
  // Murallas sueltas: siguen la pared que choca la pelota, con remate de oro, pasto en el lomo y almenas gastadas
  for (const { shape, h } of hole.def.ridges ?? []) {
    if (!('tube' in shape)) continue;
    const path = smoothPath(shape.tube).map((p) => ({ x: p.x, y: 0, z: p.z }));
    const line = lineOf(path, step);
    const n = line.pts.length - 1;
    const half = shape.tube[0][2] * YARD + 0.65;
    const [a, b] = [line.pts[0], line.pts[1]]; // las puntas llegan hasta donde termina el medio punto de la pared
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    const [c, d] = [line.pts[n], line.pts[n - 1]];
    const m = Math.hypot(d.x - c.x, d.z - c.z);
    line.pts[0] = { x: a.x - ((b.x - a.x) / l) * half, y: 0, z: a.z - ((b.z - a.z) / l) * half };
    line.pts[n] = { x: c.x - ((d.x - c.x) / m) * half, y: 0, z: c.z - ((d.z - c.z) / m) * half };
    const tops = path.length ? line.pts.map((p) => hole.height(p.x, p.z)) : [];
    const foot = line.pts.map((p, i) => Math.min(...[-1, 1].map((k) => hole.height(p.x + line.nx[i] * k * (half + 1.6), p.z + line.nz[i] * k * (half + 1.6)))) - 0.8);
    tops[0] = tops[1];
    tops[n] = tops[n - 1];
    const y = (i: number): number => tops[i] + 0.12;
    const deep = h + 3;
    const side = (k: number): void => {
      const first = w.kind.length;
      line.pts.forEach((p, i) => {
        for (const v of [0, 1]) {
          w.pos.push(p.x + line.nx[i] * k * (half + 0.18 * v), v ? Math.min(foot[i], y(i) - deep) : y(i), p.z + line.nz[i] * k * (half + 0.18 * v));
          w.uv.push(line.s[i] + (k > 0 ? 0 : 57), v ? y(i) - Math.min(foot[i], y(i) - deep) : 0);
          w.kind.push(IVY);
        }
        if (i) w.index.push(first + i * 2 - 2, first + i * 2, first + i * 2 - 1, first + i * 2 - 1, first + i * 2, first + i * 2 + 1);
      });
      const o = k * (half + 0.16);
      strip(w, line, (i) => [o, y(i) + 0.22], (i) => [o, y(i) - 0.3], GOLD);
      strip(w, line, (i) => [k * (half - 0.45), y(i) + 0.22], (i) => [o, y(i) + 0.22], GOLD);
    };
    side(1);
    side(-1);
    strip(w, line, (i) => [half - 0.45, y(i) + 0.16], (i) => [0.45 - half, y(i) + 0.16], GRASS);
    for (const i of [0, n]) {
      const ring = [[-half, y(i) + 0.2], [half, y(i) + 0.2], [half, Math.min(foot[i], y(i) - deep)], [-half, Math.min(foot[i], y(i) - deep)]] as const;
      const first = w.kind.length;
      for (const [s, v] of ring) {
        w.pos.push(line.pts[i].x + line.nx[i] * s, v, line.pts[i].z + line.nz[i] * s);
        w.uv.push(s + 20, y(i) - v);
        w.kind.push(IVY);
      }
      w.index.push(...(i ? [first, first + 2, first + 1, first, first + 3, first + 2] : [first, first + 1, first + 2, first, first + 2, first + 3]));
    }
    for (let s = 0.9; s < line.s[n] - 0.9; s += 2.7) {
      if (r() < 0.3) continue; // faltan algunas
      const i = Math.max(1, line.s.findIndex((q) => q >= s));
      const u = (s - line.s[i - 1]) / (line.s[i] - line.s[i - 1]);
      const [p, q] = [line.pts[i - 1], line.pts[i]];
      const tall = 0.62 * (r() < 0.25 ? 0.55 : 1);
      for (const k of [-1, 1]) merlon(w, p.x + (q.x - p.x) * u + line.nx[i] * k * (half - 0.28), y(i) + 0.2, p.z + (q.z - p.z) * u + line.nz[i] * k * (half - 0.28), line.nx[i], line.nz[i], tall);
    }
  }
  for (const { pts, r: half } of hole.decks) {
    const line = lineOf(pts, step);
    const n = line.pts.length - 1;
    const hang = arches(line, [0, line.s[n]], 1.1);
    const y = (i: number): number => line.pts[i].y;
    strip(w, line, (i) => [half - 0.6, y(i)], (i) => [0.6 - half, y(i)], GRASS);
    for (const k of [-1, 1]) {
      const [q, o] = [k * (half - 0.6), k * (half + 0.25)];
      strip(w, line, (i) => [q, y(i) - 0.05], (i) => [q, y(i) + 0.1], GOLD);
      strip(w, line, (i) => [q, y(i) + 0.1], (i) => [o, y(i) + 0.1], GOLD);
      strip(w, line, (i) => [o, y(i) + 0.1], (i) => [o, y(i) - 0.34], GOLD);
      strip(w, line, (i) => [o - k * 0.14, y(i) - 0.34], (i) => [o - k * 0.14, y(i) - hang[i]], STONE);
    }
    strip(w, line, (i) => [half + 0.11, y(i) - hang[i]], (i) => [-half - 0.11, y(i) - hang[i]], STONE);
  }
  for (const { pts, r: half } of hole.flumes) {
    const line = lineOf(pts, step);
    const n = line.pts.length - 1;
    const y = (i: number): number => line.pts[i].y;
    const posts = hole.blocks.slice(0, hole.def.blocks?.length ?? 0);
    const stone = posts.length > 0; // el acueducto tiene pilares; el río suelto es todo nube
    const flow = new THREE.Mesh(ribbon([...line.pts, { ...line.pts[n] }].map((p, i) => ({ ...p, y: p.y - (i > n ? 0 : 0.02), r: half + (stone ? 0.1 : 0.5) })).slice(0, n + 1)), milk(kit));
    flow.receiveShadow = true;
    flow.name = 'río de nube';
    group.add(flow);
    if (stone) {
      const feet = posts.map((b) => line.s[line.pts.reduce((m, p, i) => (Math.hypot(p.x - b.x, p.z - b.z) < Math.hypot(line.pts[m].x - b.x, line.pts[m].z - b.z) ? i : m), 0)]).sort((a, b) => a - b);
      const hang = arches(line, feet, 1.5);
      for (const k of [-1, 1]) {
        const [q, o] = [k * (half + 0.1), k * (half + 0.95)];
        strip(w, line, (i) => [q, y(i) - 0.5], (i) => [q, y(i) + 0.75], STONE);
        strip(w, line, (i) => [q - k * 0.1, y(i) + 0.75], (i) => [q - k * 0.1, y(i) + 1], GOLD);
        strip(w, line, (i) => [q - k * 0.1, y(i) + 1], (i) => [o + k * 0.15, y(i) + 1], GOLD);
        strip(w, line, (i) => [o + k * 0.15, y(i) + 1], (i) => [o + k * 0.15, y(i) + 0.55], GOLD);
        strip(w, line, (i) => [o, y(i) + 0.55], (i) => [o, y(i) - hang[i]], STONE);
        cap(w, { ...line, pts: line.pts.map((p, i) => ({ ...p, z: p.z + (i ? -0.05 : 0.05) })) }, 0, [[q, y(0) - 0.12], [o, y(0) - 0.12], [o, y(0) - 0.55], [0, y(0) - 0.55], [0, y(0) - 0.12]], GOLD);
        for (const i of [0, n]) cap(w, line, i, [[q, y(i) + 0.95], [o, y(i) + 0.95], [o, y(i) - hang[i]], [0, y(i) - hang[i]], [0, y(i) - 0.15], [q, y(i) - 0.15]], STONE);
      }
      strip(w, line, (i) => [half + 0.95, y(i) - hang[i]], (i) => [-half - 0.95, y(i) - hang[i]], STONE);
      for (const b of posts) pillar(w, b.x, b.z, half + 0.95, Math.max(b.base, hole.abyss - 16), b.top - 1.2);
    }
    // La boca: la nube se vuelca hasta el suelo
    const [a, b] = [line.pts[n - 1], line.pts[n]];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const [dx, dz] = [(b.x - a.x) / l, (b.z - a.z) / l];
    const drop = Math.max(0.4, b.y - hole.height(b.x + dx * 2.2, b.z + dz * 2.2));
    const spill = new THREE.Mesh(ribbon(Array.from({ length: 8 }, (_, i) => ({ x: b.x + dx * 2.6 * (i / 7) ** 0.7, y: b.y - 0.02 - drop * (i / 7) ** 1.7, z: b.z + dz * 2.6 * (i / 7) ** 0.7, r: half * (1 + 0.12 * i / 7) }))), flow.material);
    group.add(spill);
    for (let i = 0; i < (low ? 8 : 14); i++) {
      const u = (i / (low ? 7 : 13)) * 2 - 1;
      const [px, pz] = [b.x + dx * (2.5 + 0.8 * r()) - dz * u * half * 1.25, b.z + dz * (2.5 + 0.8 * r()) + dx * u * half * 1.25];
      edge.push({ x: px, z: pz, y: hole.top(px, pz) - 0.15, size: 0.5 + 0.7 * r(), turn: r() * 6.28, long: 1.3 });
    }
    line.pts.forEach((p, i) => {
      for (const k of [-1, 1]) {
        if (stone && r() > 0.5) continue;
        const d = k * (half + (stone ? -0.15 : 0.15 + 0.35 * r()));
        edge.push({ x: p.x + line.nx[i] * d, z: p.z + line.nz[i] * d, y: p.y - (stone ? 0.2 : 0.35), size: stone ? 0.3 + 0.3 * r() : 0.75 + 0.75 * r() ** 2, turn: r() * 6.28, long: 1 + 0.5 * r() });
      }
      if (stone || i % 2) return;
      belly.push({ x: p.x + (r() - 0.5) * half * 0.5, z: p.z + (r() - 0.5) * half * 0.5, y: p.y - half * (0.42 + 0.2 * r()), size: half * (0.95 + 0.3 * r()), turn: Math.atan2(-line.nx[i], line.nz[i]) + 1.57, long: 1.1 });
    });
    if (stone) continue;
    const [s0, s1] = [line.pts[0], line.pts[1]]; // la punta de arriba, redonda
    for (let i = 0; i < 9; i++) {
      const g = Math.atan2(s0.x - s1.x, s0.z - s1.z) + (i / 8 - 0.5) * 3.2;
      edge.push({ x: s0.x + Math.sin(g) * half * 1.05, z: s0.z + Math.cos(g) * half * 1.05, y: s0.y - 0.3, size: 0.8 + 0.6 * r(), turn: r() * 6.28, long: 1.2 });
    }
  }
  if (w.index.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(w.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(w.uv, 2));
    g.setAttribute('kind_', new THREE.Float32BufferAttribute(w.kind, 1));
    g.setIndex(w.index);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material());
    m.castShadow = m.receiveShadow = true;
    m.name = 'puentes';
    group.add(m);
  }
  return { group, edge, belly };
}

// Almena: un bloque chico sobre el remate.
function merlon(w: Shell, x: number, y: number, z: number, nx: number, nz: number, tall: number): void {
  const at = (a: number, b: number, v: number): void => void w.pos.push(x + nz * a * 0.62 + nx * b * 0.24, y + v * tall, z - nx * a * 0.62 + nz * b * 0.24);
  const face = (quad: readonly (readonly [number, number, number])[]): void => {
    const first = w.kind.length;
    for (const [a, b, v] of quad) {
      at(a, b, v);
      w.uv.push(a * 0.62 + 0.95, v * 0.8);
      w.kind.push(STONE);
    }
    w.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  for (const k of [-1, 1]) {
    face([[-1, k, 0], [1, k, 0], [1, k, 1], [-1, k, 1]]);
    face([[k, -1, 0], [k, 1, 0], [k, 1, 1], [k, -1, 1]]);
  }
  face([[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]);
}

// Pilar cuadrado que se ensancha abajo, con fajas de oro. Sale de la tierra o de las nubes.
function pillar(w: Shell, x: number, z: number, wide: number, foot: number, top: number): void {
  const LEVELS: readonly [y: number, half: number, kind: number][] = [[top, 0.01, STONE], [top, wide, STONE], [top - 1.4, wide, STONE], [top - 1.4, wide * 0.72, GOLD], [top - 2, wide * 0.72, GOLD], [top - 2, wide * 0.6, STONE], [(top + foot) / 2 + 0.5, wide * 0.64, STONE], [(top + foot) / 2 + 0.5, wide * 0.72, GOLD], [(top + foot) / 2 - 0.2, wide * 0.72, GOLD], [(top + foot) / 2 - 0.2, wide * 0.68, STONE], [foot, wide * 0.8, STONE]];
  const corner = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  for (let k = 1; k < LEVELS.length; k++) {
    const [[y0, h0], [y1, h1, kind]] = [LEVELS[k - 1], LEVELS[k]];
    corner.forEach(([a, b], i) => {
      const [c, d] = corner[(i + 1) % 4];
      const first = w.kind.length;
      for (const [u, v, h, y, s] of [[a, b, h0, y0, 0], [c, d, h0, y0, 1], [a, b, h1, y1, 0], [c, d, h1, y1, 1]]) {
        w.pos.push(x + u * h * 0.62, y, z + v * h);
        w.uv.push(s * h * 2, y);
        w.kind.push(kind);
      }
      w.index.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
    });
  }
}
