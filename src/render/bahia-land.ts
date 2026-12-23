import * as THREE from 'three';
import data from '../tracks/bahia-coral.json';
import { SHOULDER_W, WALL_T } from '../sim/track';
import type { Track } from '../sim/track';
import { terrainCell } from './terrain';
import type { Terrain } from './terrain';
import { quality } from './quality';

// Isla de Bahía Coral (M-00): la tierra sale de la Pista. Cerca de cada tramo apoyado en tierra el suelo va a su altura; del
// lado del mar cae en playa (tramos bajos) o en acantilado (tramos altos), y adentro de la vuelta sigue como montaña.
// Una sola grilla de alturas: la usan el suelo dibujado, el agua (profundidad), los faldones y el decorado.

export const WATER_Y = -2.3; // más abajo que el borde hundido de cualquier curva con peralte
const SEABED = -8;
const REACH = 150; // m hasta donde un tramo influye en la tierra
const BIN = 24;
type Marks = Record<string, [number, number]>;
export const MARKS = (data as unknown as { generated: { marks: Marks } }).generated.marks;

// Contornos de lo que es montaña aunque ningún tramo pase cerca (x, z).
const INLAND: [number, number][][] = [
  [[-116, 34], [-60, 26], [120, 24], [140, 50], [152, 100], [155, 190], [150, 250], [140, 300], [120, 322], [80, 318], [66, 300], [78, 262], [60, 226], [-60, 226], [-118, 180]],
  [[-138, -84], [-138, -176], [-180, -218], [-222, -176], [-222, -140], [-204, -96], [-170, -76]],
];
// Agua metida en la tierra: la laguna del puente, el canal de la cascada, la pileta del pueblo. El segundo valor, m de hondo.
const POOLS: { poly: [number, number][]; bed: number; bank?: number }[] = [ // bank: m que tarda la orilla
  { poly: [[183, 145], [200, 150], [246, 146], [250, 250], [196, 258], [184, 252]], bed: -5.1 },
  { poly: [[162.6, 212], [168.6, 210], [168.6, 266], [160, 264]], bed: -5, bank: 1 },
  { poly: [[52, 36], [60, 31], [74, 31], [82, 38], [78, 50], [66, 54], [55, 48]], bed: -4 },
];
// Lomas y picos: x, z, radio, m de alto.
const HILLS: [number, number, number, number][] = [
  [10, 140, 52, 20], [-60, 120, 34, 9], [70, 120, 40, 8], [116, 90, 36, 8], [-180, -168, 26, 8], [124, 247, 15, 17], [112, 180, 34, 6],
];

export const hash2 = (x: number, z: number): number => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
export function noise2(x: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const u = (x - i) * (x - i) * (3 - 2 * (x - i));
  const v = (z - j) * (z - j) * (3 - 2 * (z - j));
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  return mix(mix(hash2(i, j), hash2(i + 1, j), u), mix(hash2(i, j + 1), hash2(i + 1, j + 1), u), v);
}
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// Distancia con signo al contorno (+ adentro).
function inside(poly: [number, number][], x: number, z: number): number {
  let d = Infinity;
  let odd = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    d = Math.min(d, Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)));
  }
  return odd ? d : -d;
}

export interface Land extends Terrain {
  ground(): THREE.Group;
  cell: number;
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  h: Float32Array; // (nx + 1) * (nz + 1)
}

interface Entry { x: number; y: number; z: number; tx: number; tz: number; tan: number; half: number; land: boolean; low: number }

function build(track: Track): Land {
  const cell = terrainCell(quality.level === 'low');
  const bins = new Map<string, Entry[]>();
  const sc = track.length / data.length;
  const spans = ([['G1', 'G3', 8], ['J1', 'J3', 6]] as const).map(([a, b, m]) => [(MARKS[a][0] + m) * sc, (MARKS[b][1] - m) * sc]); // puentes: sin tierra debajo
  let [ax, bx, az, bz] = [Infinity, -Infinity, Infinity, -Infinity];
  track.branches.forEach((br, bi) => br.samples.forEach((sm, i) => {
    [ax, bx, az, bz] = [Math.min(ax, sm.x), Math.max(bx, sm.x), Math.min(az, sm.z), Math.max(bz, sm.z)];
    if (br.holes.some(([a, b]) => sm.s > a && sm.s < b)) return;
    const bridge = bi === 0 ? spans.some(([a, b]) => sm.s > a && sm.s < b) : br.id !== 'banco';
    const e: Entry = { x: sm.x, y: sm.y, z: sm.z, tx: sm.tx, tz: sm.tz, tan: Math.tan(sm.bank), half: sm.w / 2 + SHOULDER_W + WALL_T, land: !bridge && i % 3 === 0, low: bridge ? 1.6 : 0.45 };
    const key = `${Math.floor(sm.x / BIN)},${Math.floor(sm.z / BIN)}`;
    (bins.get(key) ?? bins.set(key, []).get(key)!).push(e);
  }));
  const M = 170;
  const x0 = Math.floor((ax - M) / cell) * cell;
  const z0 = Math.floor((az - M) / cell) * cell;
  const nx = Math.ceil((bx + M - x0) / cell);
  const nz = Math.ceil((bz + M - z0) / cell);

  const node = (x: number, z: number): number => {
    const bed = SEABED + 2.4 * noise2(x * 0.02, z * 0.02) + 0.8 * noise2(x * 0.09, z * 0.09);
    let sum = 0;
    let weight = 0;
    let near = Infinity;
    let cap = Infinity;
    const R = Math.ceil(REACH / BIN);
    const cx = Math.floor(x / BIN);
    const cz = Math.floor(z / BIN);
    for (let i = cx - R; i <= cx + R; i++) for (let j = cz - R; j <= cz + R; j++) for (const e of bins.get(`${i},${j}`) ?? []) {
      const dx = x - e.x;
      const dz = z - e.z;
      const d = Math.hypot(dx, dz) - e.half;
      if (d > REACH) continue;
      if (e.land) {
        const w = 1 / (Math.max(0, d) + 2.5) ** 3;
        sum += w * e.y;
        weight += w;
        near = Math.min(near, d);
      }
      // Nada de tierra por encima de la calzada: debajo queda hundida y al costado sube con pendiente limitada.
      const along = dx * e.tx + dz * e.tz;
      if (Math.abs(along) > cell * 0.8 + 1) continue;
      const lat = dx * e.tz - dz * e.tx;
      const a = Math.abs(lat);
      const lim = Math.max(-e.half, Math.min(e.half, lat));
      const out = Math.max(0, a - e.half - cell * 0.7);
      cap = Math.min(cap, e.y - lim * e.tan - (out > 0 ? 0.3 : e.low) + (e.land || e.low < 1 ? out * (0.3 + 0.16 * Math.min(12, out)) : out * 3));
    }
    let h = bed;
    if (weight > 0) {
      const level = sum / weight;
      const inland = Math.max(...INLAND.map((p) => inside(p, x, z)));
      const cliff = smooth(2.5, 9, level);
      const wob = (noise2(x * 0.045, z * 0.045) - 0.5) * 2;
      const d = Math.max(0, near - 3 + wob * (3.5 - cliff) );
      const shore = level - 0.25 - d * (0.17 + 1.6 * cliff) - Math.max(0, d - 14) * 0.05;
      const hill = HILLS.reduce((t, [hx, hz, r, y]) => t + y * Math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / (r * r)), 0);
      const raw = (hill + 5 * (noise2(x * 0.03 + 9, z * 0.03) - 0.3)) * smooth(2, 26, near);
      const step = Math.floor(raw / 5);
      const mount = level - 0.25 + raw + (5 * (step + smooth(0.45, 0.95, raw / 5 - step)) - raw) * 0.85 * smooth(10, 30, near); // en terrazas de roca
      const k = smooth(-7, 7, inland);
      h = Math.max(bed, shore + (Math.max(shore, mount) - shore) * k);
    }
    for (const p of POOLS) {
      const k = smooth(-3 / (p.bank ? 3 : 1), p.bank ?? 4, inside(p.poly, x, z) + (noise2(x * 0.12, z * 0.12) - 0.5) * (p.bank ? 0 : 3));
      if (k > 0) h = Math.min(h, h + (p.bed - h) * k);
    }
    // Hacia el borde de la grilla el fondo baja hasta el del mar abierto.
    const rim = Math.min(x - x0, z - z0, x0 + nx * cell - x, z0 + nz * cell - z);
    return Math.min(h, cap, SEABED + 30 * smooth(0, 90, rim));
  };

  const h = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) h[j * (nx + 1) + i] = node(x0 + i * cell, z0 + j * cell);
  const at = (i: number, j: number): number => h[Math.max(0, Math.min(nz, j)) * (nx + 1) + Math.max(0, Math.min(nx, i))];
  const heightAt = (x: number, z: number): number => {
    const fx = (x - x0) / cell;
    const fz = (z - z0) / cell;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return SEABED;
    const u = fx - i;
    const v = fz - j;
    const h00 = at(i, j);
    const h11 = at(i + 1, j + 1);
    return v > u ? h00 + (h11 - at(i, j + 1)) * u + (at(i, j + 1) - h00) * v : h00 + (at(i + 1, j) - h00) * u + (h11 - at(i + 1, j)) * v;
  };
  // Donde el triángulo entre nodos asoma sobre la calzada o la banquina, sus nodos bajan lo que sobra.
  for (let pass = 0; pass < 3; pass++) for (const br of track.branches) for (const sm of br.samples) {
    if (br.holes.some(([a, b]) => sm.s > a && sm.s < b)) continue;
    const o = sm.w / 2 + SHOULDER_W + WALL_T;
    for (let k = -8; k <= 8; k++) {
      const lat = (k / 8) * o;
      const x = sm.x + sm.tz * lat;
      const z = sm.z - sm.tx * lat;
      const over = heightAt(x, z) - (sm.y - lat * Math.tan(sm.bank) - 0.15);
      if (over <= 0) continue;
      const i = Math.floor((x - x0) / cell);
      const j = Math.floor((z - z0) / cell);
      for (const [p, q] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) h[q * (nx + 1) + p] -= over;
    }
  }
  const seatAt = (x: number, z: number, r: number): number => {
    let low = heightAt(x, z);
    const c = low;
    for (let k = 0; k < 8; k++) low = Math.min(low, heightAt(x + Math.sin((k * Math.PI) / 4) * r, z + Math.cos((k * Math.PI) / 4) * r));
    return Math.max(low, c - 1.2);
  };
  return { cell, x0, z0, nx, nz, h, heightAt, groundAt: heightAt, seatAt, ground: () => landMesh({ cell, x0, z0, nx, nz, h }), mesh: () => { throw new Error('la isla se dibuja con ground()'); } };
}

const cache = new WeakMap<Track, Land>();
export function getLand(track: Track): Land {
  let t = cache.get(track);
  if (!t) cache.set(track, (t = build(track)));
  return t;
}

type GridData = Pick<Land, 'cell' | 'x0' | 'z0' | 'nx' | 'nz' | 'h'>;
// Malla con índice de las celdas que pasan `keep`; `y` da la altura de cada nodo.
export function gridGeometry(g: GridData, y: (k: number) => number, keep: (a: number, b: number, c: number, d: number, i: number, j: number) => boolean): THREE.BufferGeometry {
  const pos = new Float32Array((g.nx + 1) * (g.nz + 1) * 3);
  for (let j = 0, k = 0; j <= g.nz; j++) for (let i = 0; i <= g.nx; i++, k++) pos.set([g.x0 + i * g.cell, y(k), g.z0 + j * g.cell], k * 3);
  const idx: number[] = [];
  for (let j = 0; j < g.nz; j++) for (let i = 0; i < g.nx; i++) {
    const a = j * (g.nx + 1) + i;
    const c = a + g.nx + 1;
    if (keep(g.h[a], g.h[a + 1], g.h[c], g.h[c + 1], i, j)) idx.push(a, c, c + 1, a, c + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

const LAND_COLOR = /* glsl */ `
#include <color_fragment>
{
  vec3 n = normalize(vLandN);
  float a = lNoise(vLandP.xz * 0.09), b = lNoise(vLandP.xz * 0.45 + 3.0), y = vLandP.y;
  float px = max(length(fwidth(vLandP)), 1e-3);
  float near = 1.0 - smoothstep(0.12, 0.6, px);
  // Arena: clara, con ondas de viento y piedritas; mojada junto al agua.
  float ripple = sin(vLandP.x * 2.1 + vLandP.z * 3.4 + 5.0 * a) * 0.5 + 0.5;
  vec3 sand = mix(vec3(0.80, 0.58, 0.32), vec3(0.88, 0.69, 0.42), smoothstep(0.35, 0.65, a));
  sand *= 1.0 - 0.09 * smoothstep(0.62, 0.7, ripple) * near;
  sand *= 1.0 - 0.22 * step(0.985, lHash(floor(vLandP.xz * 3.0))) * near;
  float wet = 1.0 - smoothstep(-2.15, -1.9, y + 0.12 * b);
  sand = mix(sand, vec3(0.55, 0.40, 0.23), wet * 0.75);
  if (y < -2.3) sand = mix(sand, vec3(0.80, 0.74, 0.5), 0.5) * (1.0 - 0.25 * smoothstep(0.55, 0.6, lNoise(vLandP.xz * 0.16)) * smoothstep(-3.1, -4.4, y));
  // Pasto en dos tonos con manchones.
  vec3 grass = mix(vec3(0.10, 0.33, 0.08), vec3(0.20, 0.46, 0.10), smoothstep(0.42, 0.5, 0.6 * a + 0.4 * b));
  grass = mix(grass, vec3(0.38, 0.58, 0.15), smoothstep(0.7, 0.75, b) * 0.6);
  float g = smoothstep(0.55, 0.85, y + 1.6 * (a - 0.5) + 0.5 * (b - 0.5));
  vec3 c = mix(sand, grass, g);
  // Roca caliza en capas donde es empinado.
  float lay = y * 0.55 + 1.1 * lNoise(vLandP.xz * 0.12);
  float band = fract(lay);
  vec3 rock = mix(vec3(0.62, 0.47, 0.34), vec3(0.82, 0.67, 0.48), lHash(vec2(floor(lay), 2.0)));
  rock *= 1.0 - 0.35 * (1.0 - smoothstep(0.05, 0.14, band)) - 0.14 * smoothstep(0.55, 0.6, lNoise(vec2((vLandP.x + vLandP.z) * 0.5, y * 0.15)));
  float moss = smoothstep(0.62, 0.68, lNoise(vLandP.xz * 0.2 + y * 0.11)) * step(0.5, y);
  rock = mix(rock, grass * 0.85, moss * 0.8);
  float steep = 1.0 - smoothstep(0.68, 0.78, n.y + 0.1 * (b - 0.5));
  diffuseColor.rgb = mix(c, rock, steep * smoothstep(-2.1, -0.4, y));
}
`;
export const LAND_NOISE = /* glsl */ `
float lHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float lNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lHash(i), lHash(i + vec2(1.0, 0.0)), f.x), mix(lHash(i + vec2(0.0, 1.0)), lHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

const CHUNK = 44; // celdas por lado de cada pedazo del suelo
function landMesh(g: GridData): THREE.Group {
  const deep = WATER_Y - 4; // más abajo el agua es opaca
  const geo = gridGeometry(g, (k) => g.h[k], (a, b, c, d) => Math.max(a, b, c, d) > deep);
  geo.computeVertexNormals();
  const mat = new THREE.MeshToonMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vLandP;\nvarying vec3 vLandN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLandP = position;\nvLandN = normal;');
    sh.fragmentShader = `varying vec3 vLandP;\nvarying vec3 vLandN;\n${LAND_NOISE}` + sh.fragmentShader.replace('#include <color_fragment>', LAND_COLOR);
  };
  mat.customProgramCacheKey = () => 'bahia-land';
  // En pedazos que comparten los vértices: lo que queda fuera de cuadro no se dibuja.
  const parts = new Map<number, number[]>();
  const idx = geo.index!.array;
  for (let k = 0; k < idx.length; k += 6) {
    const i = idx[k] % (g.nx + 1);
    const j = Math.floor(idx[k] / (g.nx + 1));
    const key = Math.floor(j / CHUNK) * 1000 + Math.floor(i / CHUNK);
    const list = parts.get(key) ?? parts.set(key, []).get(key)!;
    for (let q = 0; q < 6; q++) list.push(idx[k + q]);
  }
  const ground = new THREE.Group();
  ground.name = 'terrain';
  for (const list of parts.values()) {
    const part = new THREE.BufferGeometry();
    part.setAttribute('position', geo.attributes.position);
    part.setAttribute('normal', geo.attributes.normal);
    part.setIndex(list);
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    for (const v of list) box.expandByPoint(p.fromBufferAttribute(geo.attributes.position as THREE.BufferAttribute, v));
    part.boundingBox = box;
    part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = Object.assign(new THREE.Mesh(part, mat), { name: 'terrain' });
    m.receiveShadow = true;
    ground.add(m);
  }
  return ground;
}
