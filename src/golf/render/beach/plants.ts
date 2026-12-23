// Palmeras, matas y pasto de la playa. Las palmeras están justo donde la simulación tiene los árboles: tronco casi derecho y copa del mismo
// radio. Todo lo demás es blando y adorna: no choca, y queda lejos de la calle y del green.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { quality } from '../../../render/quality';
import { BEACH, random, YARD } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import type { Fields } from './ground';
import { PALETTE } from './ground';
import { air, cell, MOVE, shared } from './kit';
import type { Cell, Kit } from './kit';

const low = quality.level === 'low';
const SWAY = /* glsl */ `
attribute float sway;
uniform float uTime; uniform vec3 uWind;
vec3 lean(vec3 root, float k) {
  float slow = sin(uTime * 1.25 + root.x * 0.13 + root.z * 0.17);
  float quick = sin(uTime * 3.3 + root.x * 1.7 + root.z * 1.3 + position.x * 2.0);
  return (vec3(uWind.x, -0.22, uWind.z) * uWind.y * (0.5 + 0.5 * slow) + vec3(0.10, 0.10, 0.08) * quick) * k * ${MOVE.toFixed(2)};
}`;
const SWAY_MAIN = /* glsl */ `
{
  mat3 im = mat3(instanceMatrix);
  float s2 = max(dot(im[0], im[0]), 1e-4);
  transformed += (transpose(im) * lean(instanceMatrix[3].xyz, sway * sqrt(s2))) / s2;
}`;
const DITHER = 'fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))';
const FLAT_FACE = THREE.ShaderChunk.normal_fragment_begin.replace(/float faceDirection = [^;]+;/, 'float faceDirection = 1.0;'); // la hoja se ilumina igual de los dos lados

interface LeafOptions { cells?: boolean; near: readonly [number, number] } // `cells`: cada mata elige su dibujo; `near`: se deshace cerca de la cámara
// Hojas: tarjetas curvas con su contorno de tinta ya pintado. A contraluz dejan pasar el sol.
function leafMaterial(kit: Kit, o: LeafOptions): THREE.MeshLambertMaterial {
  const place = (sh: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }): void => {
    Object.assign(sh.uniforms, { uTime: air.time, uWind: air.wind });
    sh.vertexShader = `${SWAY}\n${o.cells ? 'attribute vec4 cell;\n' : ''}` + sh.vertexShader
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n${o.cells ? '#ifdef USE_MAP\n  vMapUv = cell.xy + uv * cell.zw;\n#endif' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY_MAIN}`);
  };
  const [from, to] = o.near;
  const mat = new THREE.MeshLambertMaterial({ map: kit.leaves, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true });
  mat.customProgramCacheKey = () => `golf-leaf-${o.cells}-${from}`;
  mat.onBeforeCompile = (sh) => {
    place(sh);
    sh.vertexShader = 'varying float vFar; varying vec3 vLeaf;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvFar = length(mvPosition.xyz); vLeaf = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying float vFar; varying vec3 vLeaf;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
  { vec2 q = vMapUv * 1024.0; float lod = log2(max(max(length(dFdx(q)), length(dFdy(q))), 1.0)); diffuseColor.a *= 1.0 + lod * 0.28; diffuseColor.rgb *= 1.0 + 0.75 * smoothstep(1.0, 4.0, lod); } // de lejos la hoja no se afina
  if (smoothstep(${from.toFixed(1)}, ${to.toFixed(1)}, vFar) < ${DITHER} + 0.01) discard;`)
      .replace('#include <normal_fragment_begin>', FLAT_FACE)
      .replace('#include <opaque_fragment>', `{ float back = max(dot(normalize(vLeaf - cameraPosition), normalize(vec3(-0.5, 0.55, 0.34))), 0.0);
  outgoingLight += diffuseColor.rgb * vec3(0.55, 0.62, 0.16) * (0.16 + 0.75 * back * back); }
#include <opaque_fragment>`);
  };
  mat.userData.inkNormal = shared(new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime: air.time, uWind: air.wind, map: { value: kit.leaves } },
    vertexShader: `${SWAY}\n${o.cells ? 'attribute vec4 cell;' : ''} varying vec2 vUv; varying float vFar;
void main() { vUv = ${o.cells ? 'cell.xy + uv * cell.zw' : 'uv'}; vec3 transformed = position; ${SWAY_MAIN} vec4 p = modelViewMatrix * instanceMatrix * vec4(transformed, 1.0); vFar = length(p.xyz); gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vFar; void main() { if (texture2D(map, vUv).a < 0.5 || vFar < ${((from + to) / 2).toFixed(1)}) discard; gl_FragColor = vec4(0.5, 0.5, 1.0, 0.0); }`,
  }));
  if (o.cells) {
    const depth = new THREE.MeshDepthMaterial({ map: kit.leaves, alphaTest: 0.5, side: THREE.DoubleSide });
    depth.onBeforeCompile = place;
    depth.customProgramCacheKey = () => 'golf-leaf-depth';
    mat.userData.depth = shared(depth);
  }
  return shared(mat);
}

// Hoja que sale del origen hacia +Z y se arquea. La textura corre a lo largo; `across` si el dibujo está acostado.
function frond(name: Cell, len: number, width: number, rise: number, droop: number, yaw: number, o: { fold?: number; rows?: number; tone?: number; across?: boolean } = {}): THREE.BufferGeometry {
  const [u0, v0, du, dv] = cell(name);
  const rows = o.rows ?? 5;
  const [pos, uv, sway, col, idx, nor]: number[][] = [[], [], [], [], [], []];
  let [y, z] = [0, 0];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const a = rise - droop * t * (0.55 + 0.45 * t);
    if (i) {
      y += (Math.sin(a) * len) / rows;
      z += (Math.cos(a) * len) / rows;
    }
    for (const u of [-0.5, 0, 0.5]) {
      pos.push(u * width, y - Math.abs(u) * width * (o.fold ?? 0.25), z);
      uv.push(...(o.across ? [u0 + t * du, v0 + (u + 0.5) * dv] : [u0 + (u + 0.5) * du, v0 + t * dv]));
      sway.push(t * t * len * 0.16);
      const k = (o.tone ?? 1) * (0.62 + 0.46 * Math.min(1, t * 1.6));
      col.push(k, k, k);
      nor.push(u * 0.9, 0.55 + 0.5 * (1 - t), 0.25 + 0.75 * t); // copa pareja: la luz la recorre como a una bola
    }
    if (i) for (const k of [0, 1]) {
      const p = (i - 1) * 3 + k;
      idx.push(p, p + 1, p + 3, p + 1, p + 4, p + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.normalizeNormals();
  return g.rotateY(yaw);
}
const fill = (g: THREE.BufferGeometry, name: string, size: number, f: (vertex: number, k: number) => number): void => {
  const n = g.attributes.position.count;
  g.setAttribute(name, new THREE.Float32BufferAttribute(Float32Array.from({ length: n * size }, (_, i) => f(Math.floor(i / size), i % size)), size));
};

function trunkShape(): THREE.BufferGeometry {
  // 1 m de alto (se estira): base ancha, apenas curvo. No se aparta más de 25 cm de la vertical con la que choca la pelota.
  const curve = new THREE.CatmullRomCurve3([[0, 0, 0], [0.16, 0.22, 0], [0.24, 0.5, 0.05], [0.14, 0.8, 0.04], [0, 1, 0]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const [rows, around] = low ? [6, 6] : [10, 8];
  const [pos, nor, idx]: number[][] = [[], [], []];
  const c = new THREE.Vector3();
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    curve.getPoint(t, c);
    const r = 0.17 + 0.09 * (1 - t) + 0.17 * Math.max(0, 1 - t * 9) + 0.05 * Math.max(0, t * 12 - 11);
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2;
      pos.push(c.x + Math.cos(a) * r, t, c.z + Math.sin(a) * r);
      nor.push(Math.cos(a), 0, Math.sin(a));
      if (i && j) {
        const k = i * (around + 1) + j;
        const b = k - around - 1;
        idx.push(b - 1, k - 1, b, b, k - 1, k);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

function crownShape(): THREE.BufferGeometry {
  // Radio 1: hojas nuevas paradas al centro, las viejas caídas afuera, y cocos.
  const parts: THREE.BufferGeometry[] = [];
  const rings: [n: number, len: number, rise: number, droop: number, tone: number][] = low
    ? [[4, 1.25, 1.15, 1.7, 1.12], [7, 1.64, 0.55, 1.75, 0.96]]
    : [[4, 1.15, 1.25, 1.5, 1.16], [7, 1.64, 0.78, 1.8, 1.04], [6, 1.56, 0.2, 1.5, 0.84]];
  rings.forEach(([n, len, rise, droop, tone], ring) => {
    for (let i = 0; i < n; i++) {
      const j = (i * 7 + ring * 3) % 5;
      parts.push(frond('palma', len * (0.94 + 0.04 * j), 0.72, rise + 0.05 * (j - 2), droop, ((i + ring * 0.37) / n) * Math.PI * 2 + 0.1 * (j - 2), { fold: 0.34, rows: low ? 4 : 6, tone: tone * (0.94 + 0.03 * j) }));
    }
  });
  const [u, v, w, h] = cell('penca'); // un punto liso del atlas, teñido
  for (let i = 0; i < (low ? 0 : 4); i++) {
    const nut = new THREE.IcosahedronGeometry(0.08, 0).translate(Math.cos(i * 1.7) * 0.11, -0.07 - 0.02 * (i % 2), Math.sin(i * 1.7) * 0.11);
    fill(nut, 'uv', 2, (_, k) => (k ? v + h * 0.4 : u + w * 0.4));
    fill(nut, 'color', 3, (_, k) => [1.5, 0.42, 0.28][k]);
    fill(nut, 'sway', 1, () => 0);
    nut.setIndex(Array.from({ length: nut.attributes.position.count }, (_, k) => k));
    parts.push(nut);
  }
  return mergeGeometries(parts);
}

function bushShape(): THREE.BufferGeometry {
  // Mata de 1 m: tarjetas que se abren desde el pie, así también se ve bien desde arriba.
  const n = low ? 3 : 5;
  return mergeGeometries(Array.from({ length: n }, (_, i) => {
    const g = new THREE.PlaneGeometry(1, 1, 1, 2).translate(0, 0.5, 0);
    const q = g.attributes.position;
    const at = Array.from({ length: q.count }, (_, k) => ({ x: q.getX(k), y: q.getY(k) }));
    at.forEach(({ x, y }, k) => q.setXYZ(k, x, y * 0.94 - 0.06, 0.06 + y * y * 0.34));
    fill(g, 'sway', 1, (k) => at[k].y ** 2 * 0.1);
    fill(g, 'color', 3, (k) => 0.55 + 0.52 * at[k].y);
    fill(g, 'normal', 3, (k, c) => [at[k].x * 0.9, 0.55 + 0.5 * at[k].y, 0.55][c]);
    g.normalizeNormals();
    return g.rotateY((i / n) * Math.PI * 2);
  }));
}

interface Shapes { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; bush: THREE.BufferGeometry; agave: THREE.BufferGeometry; vine: THREE.BufferGeometry; wood: THREE.MeshLambertMaterial; palm: THREE.MeshLambertMaterial; leaf: THREE.MeshLambertMaterial; plain: THREE.MeshLambertMaterial }
let shapes: Shapes | null = null;
function getShapes(kit: Kit): Shapes {
  if (shapes) return shapes;
  const count = low ? 8 : 13;
  const agave = mergeGeometries(Array.from({ length: count }, (_, i) => frond('penca', 0.95 + 0.12 * (i % 3), 0.3, 1.25 - 0.32 * (i % 3), 0.7, i * 2.4, { fold: -0.5, rows: 3, tone: 0.88 + 0.12 * (i % 3), across: true })));
  const vine = new THREE.PlaneGeometry(1.7, 1, 4, 3).rotateX(-Math.PI / 2).translate(0, 0.05, 0);
  const [u, v, w, h] = cell('guia');
  const uv = vine.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u + uv.getX(i) * w, v + uv.getY(i) * h);
  fill(vine, 'sway', 1, () => 0);
  fill(vine, 'color', 3, () => 1);
  const wood = new THREE.MeshLambertMaterial({ color: 0xc2a078 });
  wood.customProgramCacheKey = () => 'golf-trunk';
  wood.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vT;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvT = vec3((instanceMatrix * vec4(transformed, 1.0)).xy, position.y);');
    sh.fragmentShader = 'varying vec3 vT;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  float ring = fract(vT.y * 2.6 + 0.12 * sin(vT.x * 9.0)); // anillos de las hojas que cayeron
  diffuseColor.rgb *= mix(0.60, 1.08, smoothstep(0.02, 0.20, ring)) * mix(1.12, 0.88, ring) * mix(0.72, 1.0, smoothstep(0.0, 0.10, vT.z)) * mix(1.0, 0.62, smoothstep(0.90, 1.0, vT.z));`);
  };
  shapes = {
    trunk: shared(trunkShape()), crown: shared(crownShape()), bush: shared(bushShape()), agave: shared(agave), vine: shared(vine),
    wood: shared(wood), palm: leafMaterial(kit, { near: [5, 9] }), leaf: leafMaterial(kit, { cells: true, near: [1.2, 2.6] }), plain: leafMaterial(kit, { near: [1.2, 2.6] }),
  };
  return shapes;
}

// En PC van de a manzanas: lo que queda fuera de cámara o de la sombra no se dibuja. En celular, todo junto: pesa más cada dibujo.
function blocks<T extends { x: number; z: number }>(list: readonly T[]): T[][] {
  if (low) return list.length ? [[...list]] : [];
  const out = new Map<string, T[]>();
  for (const s of list) {
    const key = `${Math.floor((s.x + 45) / 90)}:${Math.floor((s.z + 45) / 90)}`;
    if (!out.get(key)?.push(s)) out.set(key, [s]);
  }
  return [...out.values()];
}

// ---- Palmeras --------------------------------------------------------------------------------------------------
export interface Palm { x: number; y: number; z: number; h: number; r: number; turn: number }
export const palms = (kit: Kit, trees: readonly Palm[], seed: number): THREE.InstancedMesh[] => blocks(trees).flatMap((b, i) => grove(kit, b, seed + i));
function grove(kit: Kit, trees: readonly Palm[], seed: number): THREE.InstancedMesh[] {
  const sink = 0.3;
  const { trunk, crown, wood, palm } = getShapes(kit);
  const [a, b] = [new THREE.InstancedMesh(trunk, wood, trees.length), new THREE.InstancedMesh(crown, palm, trees.length)];
  const o = new THREE.Object3D();
  const r = random(seed);
  const c = new THREE.Color();
  trees.forEach((t, i) => {
    o.rotation.set(0, t.turn, 0);
    o.position.set(t.x, t.y - sink, t.z);
    o.scale.set(1, t.h + sink, 1);
    o.updateMatrix();
    a.setMatrixAt(i, o.matrix);
    a.setColorAt(i, c.setScalar(0.88 + 0.24 * r()));
    o.position.y = t.y + t.h;
    o.scale.setScalar(t.r);
    o.updateMatrix();
    b.setMatrixAt(i, o.matrix);
    const warm = r();
    b.setColorAt(i, c.setRGB(0.92 + 0.24 * warm, 0.96 + 0.1 * warm, 0.94 - 0.2 * warm));
  });
  [a.name, b.name] = ['troncos', 'copas'];
  a.receiveShadow = true;
  for (const m of [a, b]) {
    m.castShadow = true;
    m.computeBoundingSphere();
  }
  return [a, b];
}

// ---- Matas -----------------------------------------------------------------------------------------------------
export interface Spot { x: number; z: number; r: number; kind: 'bush' | 'grass' | 'agave' | 'vine'; cell: Cell; size: number; turn: number; tint: number }
// Metros hasta la línea de juego (salida, piques, bandera).
export function toLine(hole: Hole, x: number, z: number): number {
  const line = [hole.def.tee, ...hole.def.route, hole.def.pin];
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, az, bx, bz] = [line[i - 1][0] * YARD, -line[i - 1][1] * YARD, line[i][0] * YARD, -line[i][1] * YARD];
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
// Dónde crece cada cosa: matas al pie de las palmeras, pasto de duna en el borde de la arena, guías sobre la arena. `keep`: lugares ocupados.
export function layPlants(hole: Hole, seed: number, keep: readonly { x: number; z: number; r: number }[]): Spot[] {
  const r = random(seed + 7);
  const out: Spot[] = [];
  const k = low ? 0.45 : 1;
  // `room`: m libres hasta la calle; el green y la salida piden más.
  const free = (x: number, z: number, room: number): boolean =>
    hole.field('fairway', x, z) > room && hole.field('green', x, z) > room + 4.5 && hole.field('bunker', x, z) > 1.6 && hole.field('stream', x, z) > 1.8 &&
    Math.hypot(x - hole.tee.x, z - hole.tee.z) > 8 + room && !keep.some((q) => Math.hypot(x - q.x, z - q.z) < q.r);
  const put = (x: number, z: number, kind: Spot['kind'], name: Cell, size: number): void => void out.push({ x, z, r: size * 0.5, kind, cell: name, size, turn: r() * 6.283, tint: 0.9 + 0.2 * r() });
  for (const t of hole.trees) {
    const n = Math.round((2 + r() * 3) * (0.4 + 0.6 * k));
    for (let i = 0; i < n; i++) {
      const [a, d] = [r() * 6.283, 0.9 + r() * 2.6];
      const [x, z] = [t.x + Math.cos(a) * d, t.z + Math.sin(a) * d];
      if (!free(x, z, 4) || hole.field('land', x, z) > -4 || toLine(hole, x, z) < 9) continue;
      const pick = r();
      if (pick < 0.13) put(x, z, 'agave', 'penca', 0.9 + 0.5 * r());
      else if (pick < 0.42) put(x, z, 'bush', 'hibisco', 1.35 + 0.7 * r());
      else if (pick < 0.72) put(x, z, 'bush', 'redonda', 1.2 + 0.8 * r());
      else put(x, z, 'grass', r() < 0.5 ? 'pasto' : 'flores', 0.9 + 0.5 * r());
    }
  }
  const area = hole.nx * hole.nz;
  // Borde pasto-arena y dunas: en grupos, a lo largo de toda la costa.
  for (let i = 0, n = area * 0.16 * k; i < n; i++) {
    const [x, z] = [hole.x0 + r() * hole.nx, hole.z0 + r() * hole.nz];
    const inland = -hole.field('land', x, z) - BEACH; // >0 en el pasto
    if (inland < -9 || inland > 2.5) continue;
    const clump = Math.sin(x * 0.21 + Math.sin(z * 0.13) * 2) * Math.sin(z * 0.19 + 1.7) + 0.35 * Math.sin(x * 0.9 + z * 0.7);
    if (inland > -2.2) {
      if (clump < -0.15 || !free(x, z, 2.5)) continue;
      const pick = r();
      if (pick < 0.66) put(x, z, 'grass', 'duna', 0.75 + 0.55 * r());
      else if (pick < 0.86) put(x, z, 'grass', 'espigas', 0.95 + 0.6 * r());
      else if (pick < 0.93 && toLine(hole, x, z) > 16 && free(x, z, 6)) put(x, z, 'bush', r() < 0.5 ? 'redonda' : 'hibisco', 1.1 + 0.8 * r());
      else put(x, z, 'grass', 'flores', 0.8 + 0.4 * r());
    } else if (clump > 0.42 && r() < 0.32 && free(x, z, 3)) {
      if (r() < 0.45) put(x, z, 'vine', 'guia', 1.2 + 0.9 * r());
      else put(x, z, 'grass', r() < 0.4 ? 'espigas' : 'duna', 0.6 + 0.5 * r());
    }
  }
  // Donde la calle termina en arena o en el agua, un cordón de matas bajas en vez de un corte.
  for (let i = 0, n = area * 0.5 * k; i < n; i++) {
    const [x, z] = [hole.x0 + r() * hole.nx, hole.z0 + r() * hole.nz];
    const [land, edge] = [hole.field('land', x, z), hole.field('fairway', x, z)];
    if (land > -BEACH && land < -4 && hole.field('bunker', x, z) > 0.5 && hole.field('bunker', x, z) < 1.2 && hole.field('green', x, z) > 4) put(x, z, 'grass', r() < 0.5 ? 'duna' : 'pasto', 0.4 + 0.25 * r()); // y marca el búnker que está en plena playa
    if (land < 1 - BEACH || land > -1.2 || hole.field('green', x, z) < 4 || hole.field('stream', x, z) < 2) continue;
    if ((edge > 0.1 && edge < 0.9) || (edge < 0.1 && land > -2.4)) put(x, z, 'grass', r() < 0.75 ? 'pasto' : 'duna', 0.36 + 0.26 * r());
  }
  // Juncos y flores en la orilla del arroyo, de a grupos: la barranca deja de ser una línea.
  for (let i = 0, n = hole.streamPath.length > 1 ? area * 0.6 * k : 0; i < n; i++) {
    const [x, z] = [hole.x0 + r() * hole.nx, hole.z0 + r() * hole.nz];
    const bank = hole.field('stream', x, z);
    if (bank < 1.1 || bank > 3.4 || hole.field('land', x, z) > -3 || hole.field('fairway', x, z) < 0.8) continue;
    const clump = Math.sin(x * 0.33 + 1.2) + Math.sin(z * 0.41 + x * 0.12);
    if (clump < 0.1 - (bank < 2 ? 0.5 : 0)) continue;
    const pick = r();
    put(x, z, 'grass', pick < 0.5 ? 'pasto' : pick < 0.68 ? 'espigas' : pick < 0.85 ? 'duna' : 'flores', 0.55 + 0.5 * r());
  }
  // Manchones de flores y pasto alto en el rough.
  for (let i = 0, n = area * 0.08 * k; i < n; i++) {
    const [x, z] = [hole.x0 + r() * hole.nx, hole.z0 + r() * hole.nz];
    if (-hole.field('land', x, z) - BEACH < 2 || !free(x, z, 2.2)) continue;
    if (Math.sin(x * 0.17 + 0.6) * Math.sin(z * 0.15 + 2.1) + 0.3 * Math.sin(x * 0.6 - z * 0.5) < 0.28) continue;
    put(x, z, 'grass', r() < 0.55 ? 'flores' : 'pasto', 0.55 + 0.45 * r());
  }
  // A los costados de la salida: canteros bajos que acompañan la mirada. Se abren con la distancia para no tapar el tiro.
  const [ax, az] = hole.def.route[0] ?? hole.def.pin;
  const long = Math.hypot(ax * YARD - hole.tee.x, -az * YARD - hole.tee.z);
  const [fx, fz] = [(ax * YARD - hole.tee.x) / long, (-az * YARD - hole.tee.z) / long];
  for (let i = 0; i < (low ? 16 : 26); i++) {
    const [f, side] = [low ? 9 + 38 * r() : 1 + 44 * r() ** 1.5, (i % 2 ? 1 : -1) * (5.6 + (low ? 4 : 7) * r() ** 1.4)]; // el celular parado ve angosto
    const wide = side * (low ? 1 : 1 + Math.max(0, f) * 0.03);
    const flowers = r() < 0.6;
    for (let n = 0, many = low ? 6 : 10; n < many; n++) {
      const [a, d] = [r() * 6.283, 1.9 * Math.sqrt(r())];
      const [u, w] = [f + Math.cos(a) * d * 1.5, wide + Math.sin(a) * d];
      const [x, z] = [hole.tee.x + fx * u - fz * w, hole.tee.z + fz * u + fx * w];
      if (-hole.field('land', x, z) - BEACH < 1 || hole.field('fairway', x, z) < 2 || hole.field('bunker', x, z) < 2 || hole.field('stream', x, z) < 2 || hole.field('green', x, z) < 7 || keep.some((q) => Math.hypot(x - q.x, z - q.z) < q.r + 0.6)) continue;
      if (n === 0 && Math.abs(w) > 9) put(x, z, 'bush', flowers ? 'hibisco' : 'redonda', 0.8 + 0.35 * r());
      else put(x, z, 'grass', flowers && n % 3 ? 'flores' : 'pasto', 0.55 + 0.4 * r());
    }
  }
  return out;
}

export function plants(hole: Hole, kit: Kit, spots: readonly Spot[]): THREE.InstancedMesh[] {
  const { bush, agave, vine, leaf, plain } = getShapes(kit);
  const o = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const n = { x: 0, y: 1, z: 0 };
  const turn = new THREE.Quaternion();
  const tint = new THREE.Color();
  const lay = (name: string, geo: THREE.BufferGeometry, mat: THREE.MeshLambertMaterial, all: readonly Spot[], flat: number, shadow: boolean): THREE.InstancedMesh[] => blocks(all).map((list) => {
    // La forma es de todos los Hoyos; qué dibujo lleva cada mata, de este.
    const own = new THREE.BufferGeometry();
    own.index = geo.index;
    for (const k of Object.keys(geo.attributes)) own.setAttribute(k, geo.attributes[k]);
    const m = new THREE.InstancedMesh(own, mat, list.length);
    const cells = new Float32Array(list.length * 4);
    list.forEach((s, i) => {
      const c = cell(s.cell);
      cells.set(c, i * 4);
      hole.normal(s.x, s.z, n);
      o.quaternion.setFromUnitVectors(up, new THREE.Vector3(n.x * flat, 1, n.z * flat).normalize()).multiply(turn.setFromAxisAngle(up, s.turn));
      o.position.set(s.x, hole.height(s.x, s.z), s.z);
      o.scale.set(s.size, s.size * (name === 'matas' ? c[3] / c[2] : 1), s.size);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, tint.setRGB(s.tint * (0.96 + 0.1 * (i % 3)), s.tint, s.tint * 0.95));
    });
    own.setAttribute('cell', new THREE.InstancedBufferAttribute(cells, 4));
    m.castShadow = shadow;
    m.receiveShadow = true;
    if (mat.userData.depth) m.customDepthMaterial = mat.userData.depth as THREE.Material;
    m.name = name;
    m.computeBoundingSphere();
    return m;
  });
  return [
    ...lay('matas', bush, leaf, spots.filter((s) => s.kind === 'bush' || s.kind === 'grass'), 0.4, !low),
    ...lay('agaves', agave, plain, spots.filter((s) => s.kind === 'agave'), 0.6, !low),
    ...lay('guias', vine, plain, spots.filter((s) => s.kind === 'vine'), 1, false),
  ];
}

// ---- Pasto del rough -------------------------------------------------------------------------------------------
// Un tablero de matitas que va con la cámara: solo existen donde hay rough, y se achican al lado de la pelota para no taparla.
export function meadow(hole: Hole, tex: Fields, kit: Kit): { mesh: THREE.Mesh; update(camera: THREE.Camera, ball: { x: number; z: number }): void } {
  const R = low ? 11 : 18;
  const count = low ? 800 : 4200;
  const r = random(19);
  const g = new THREE.InstancedBufferGeometry();
  const card = mergeGeometries([0, 1].map((i) => new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateY(i * 1.57)));
  g.index = card.index;
  g.setAttribute('position', card.attributes.position);
  g.setAttribute('uv', card.attributes.uv);
  fill(g, 'normal', 3, (_, k) => (k === 1 ? 1 : 0));
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 < 2 ? r() * 2 * R : r())), 4));
  g.instanceCount = count;
  const [ball, mid] = [new THREE.Vector2(1e5, 1e5), new THREE.Vector2()];
  const look = new THREE.Vector3();
  const mat = new THREE.MeshLambertMaterial({ map: kit.leaves, alphaTest: 0.5, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'golf-meadow';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uA: { value: tex.a }, uB: { value: tex.b }, uBox: { value: tex.box }, uFoam: { value: kit.foam }, uTime: air.time, uWind: air.wind,
      uBall: { value: ball }, uMid: { value: mid }, uTeeAt: { value: new THREE.Vector2(hole.tee.x, hole.tee.z) }, uRough: { value: new THREE.Color(PALETTE.rough) },
      uBlade: { value: new THREE.Vector4(...cell('pasto')) }, uBloom: { value: new THREE.Vector4(...cell('flores')) },
    });
    sh.vertexShader = `attribute vec4 spot; uniform sampler2D uA, uB, uFoam; uniform vec4 uBox, uBlade, uBloom; uniform float uTime; uniform vec3 uWind; uniform vec2 uTeeAt, uBall, uMid; varying vec4 vG; varying vec3 vTone;\n` + sh.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nbool flower = spot.w > 0.955;\nvMapUv = (flower ? uBloom.xy : uBlade.xy) + uv * (flower ? uBloom.zw : uBlade.zw);')
      .replace('#include <begin_vertex>', `
  vec2 w = uMid + mod(spot.xy - uMid + ${R.toFixed(1)}, ${(2 * R).toFixed(1)}) - ${R.toFixed(1)};
  vec2 fuv = (w - uBox.xy + 0.5) / uBox.zw;
  vec4 F = texture2D(uA, fuv), S = texture2D(uB, fuv);
  vec2 q = vec2(w.x, -w.y);
  float n = texture2D(uFoam, q * 0.019).b, n2 = texture2D(uFoam, q.yx * 0.0061 + 0.3).b;
  vTone = mix(vec3(0.80, 0.93, 0.80), vec3(1.16, 1.06, 0.74), smoothstep(0.28, 0.72, n * 0.6 + n2 * 0.4));
  float eye = length(w - cameraPosition.xz);
  float k = smoothstep(-17.0, -18.4, F.x) * smoothstep(0.1, 1.4, F.y) * smoothstep(2.9, 4.4, F.z) * smoothstep(0.5, 1.2, F.w) * smoothstep(0.6, 1.8, S.r) * smoothstep(4.4, 5.4, length(w - uTeeAt));
  k *= (1.0 - smoothstep(${(R * 0.7).toFixed(1)}, ${R.toFixed(1)}, length(w - uMid))) * smoothstep(0.8, 1.8, eye) * mix(0.12, 1.0, smoothstep(0.35, 2.2, length(w - uBall)));
  float tall = (0.13 + 0.13 * spot.z * spot.z) * (flower ? 1.35 : 1.0) * k;
  float a = spot.z * 40.0;
  vec3 p = position; p.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xz * 1.7;
  vec3 transformed = p * tall;
  transformed.xz += uWind.xz * uWind.y * p.y * tall * (0.35 + 0.3 * sin(uTime * 2.2 + w.x * 0.5 + w.y * 0.4)) * ${MOVE.toFixed(2)};
  transformed += vec3(w.x, S.b - 0.015, w.y);
  vG = vec4(position.y, k, flower ? 1.0 : 0.0, spot.z);`);
    sh.fragmentShader = 'uniform vec3 uRough; varying vec4 vG; varying vec3 vTone;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `if (vG.y < 0.02) discard;\n#include <map_fragment>
  float lum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
  bool petal = vG.z > 0.5 && diffuseColor.r > diffuseColor.g * 0.86;
  if (!petal) diffuseColor.rgb = uRough * vTone * mix(0.70, 1.22, vG.x) * (0.62 + lum * 1.05) * (0.92 + 0.16 * vG.w);`)
      .replace('#include <normal_fragment_begin>', FLAT_FACE);
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.userData.noInk = true;
  mesh.receiveShadow = true;
  mesh.name = 'pasto';
  return {
    mesh,
    update(camera, at) {
      ball.set(at.x, at.z);
      camera.getWorldDirection(look);
      mid.set(camera.position.x + look.x * R * 0.85, camera.position.z + look.z * R * 0.85);
      mesh.visible = camera.position.y - hole.height(camera.position.x, camera.position.z) < 9; // desde el aire no se distingue
    },
  };
}
