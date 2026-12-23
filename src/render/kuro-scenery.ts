import * as THREE from 'three';
import { SHOULDER_W, WALL_T } from '../sim/track';
import type { Branch, Track, TrackSample } from '../sim/track';
import { canvasTex, lateralPt, Layer, loadPiece, patchHeightFog, rng, tightCurves } from './scenery';
import type { Chunk, Piece, Scenery, SceneryRig } from './scenery';
import { createKuroSky } from './kuro-sky';
import { getKuroTerrain } from './kuro-road';
import { adsTexture, canalMaterial, glyph, icon, ICONS, posterAtlas, screenMaterial, TALL_ADS, WIDE_ADS } from './kuro-ads';
import { createSmoke } from './smoke';
import type { SmokeSource } from './smoke';
import { GROUND_Y } from './terrain';
import { quality } from './quality';
import { aimSun, setupSunShadow } from './sun-shadow';
import { kartLight } from './toon-light';

// Ambientación de Kuro City (K-03/K-04): edificios con ventanas y carteles, mercado, azoteas, cartel gigante del salto,
// templo y tren. Lo repetido va en mallas fusionadas por manzana; los modelos de public/models/kuro, con Layer (scenery).
// Todo se ubica midiendo contra las muestras de la Pista: nada entra al paso ni a la banquina.

const HAZE = 0x2c1b52;
const NEON = { pink: 0xff2f8e, cyan: 0x1fe0ee, yellow: 0xffe23a };
const EDGE = SHOULDER_W + WALL_T; // del asfalto a la cara exterior del muro
const PIECES = ['templo', 'puerta', 'puesto_a', 'expendedora', 'tanque', 'fachada'] as const;
const low = quality.level === 'low';

// ---- medidas contra la Pista ------------------------------------------------------------------------------

export interface Box { x: number; z: number; yaw: number; w: number; d: number } // planta: w a lo ancho del frente, d de fondo

// Distancia de un punto a la planta (0 adentro).
function boxDist(b: Box, x: number, z: number): number {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const dx = x - b.x;
  const dz = z - b.z;
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - b.w / 2), Math.max(0, Math.abs(dx * s + dz * c) - b.d / 2));
}
const corners = (b: Box): [number, number][] => {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([i, j]) => {
    const u = (i * b.w) / 2;
    const v = (j * b.d) / 2;
    return [b.x + u * c + v * s, b.z - u * s + v * c];
  });
};
export function boxesTouch(a: Box, b: Box): boolean {
  if (Math.hypot(a.x - b.x, a.z - b.z) > (Math.hypot(a.w, a.d) + Math.hypot(b.w, b.d)) / 2) return false;
  const pa = corners(a);
  const pb = corners(b);
  for (const yaw of [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2]) {
    const ux = Math.cos(yaw);
    const uz = -Math.sin(yaw);
    const span = (p: [number, number][]): [number, number] => {
      const v = p.map(([x, z]) => x * ux + z * uz);
      return [Math.min(...v), Math.max(...v)];
    };
    const [a0, a1] = span(pa);
    const [b0, b1] = span(pb);
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}

const G = 24;
export function createSpace(track: Track) {
  const cells = new Map<string, TrackSample[]>();
  for (const br of track.branches) for (const sm of br.samples) {
    const key = `${Math.floor(sm.x / G)},${Math.floor(sm.z / G)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(sm);
  }
  const near = function* (x: number, z: number, r: number): Generator<TrackSample> {
    for (let i = Math.floor((x - r) / G); i <= Math.floor((x + r) / G); i++) for (let j = Math.floor((z - r) / G); j <= Math.floor((z + r) / G); j++) yield* cells.get(`${i},${j}`) ?? [];
  };
  const drop = (sm: TrackSample): number => (sm.w / 2 + EDGE) * Math.abs(Math.tan(sm.bank));
  return {
    // Altura máxima de algo con esa planta: Infinity si no pasa ninguna carretera; bajo un viaducto, hasta su losa.
    ceiling(b: Box, gap: number): number {
      let top = Infinity;
      const r = Math.hypot(b.w, b.d) / 2 + 14;
      for (const sm of near(b.x, b.z, r)) if (boxDist(b, sm.x, sm.z) < sm.w / 2 + EDGE + gap) top = Math.min(top, sm.y - drop(sm) - 2.6);
      return top;
    },
    // ¿Está libre la franja de alturas y0..y1 sobre esa planta?
    free(b: Box, y0: number, y1: number, gap = 0.3): boolean {
      const r = Math.hypot(b.w, b.d) / 2 + 14;
      for (const sm of near(b.x, b.z, r)) {
        if (sm.y + drop(sm) + 6 < y0 || sm.y - drop(sm) - 1.6 > y1) continue;
        if (boxDist(b, sm.x, sm.z) < sm.w / 2 + EDGE + gap) return false;
      }
      return true;
    },
    // Altura de la carretera más cercana y a qué distancia queda su borde.
    road(x: number, z: number, r: number): { y: number; d: number } {
      let best = { y: 0, d: Infinity };
      for (const sm of near(x, z, r)) {
        const d = Math.hypot(sm.x - x, sm.z - z) - sm.w / 2 - EDGE;
        if (d < best.d) best = { y: sm.y, d };
      }
      return best;
    },
  };
}

// ---- mallas fusionadas ------------------------------------------------------------------------------------

// Cajas fusionadas con color por vértice. `fac` = (m a lo largo de la cara, m de altura, semilla, clase): ver FACADE.
const KIND = { wall: 0, plain: 1, glow: 2 };
class Boxes {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  fac: number[] = [];
  private quad(p: number[][], n: number[], c: THREE.Color, uv: number[][], seed: number, kind: number): void {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(...p[k]);
      this.nor.push(...n);
      this.col.push(c.r, c.g, c.b);
      this.fac.push(uv[k][0], uv[k][1], seed, kind);
    }
  }
  // Base en y; `yaw` gira el frente (+Z). `pitch` no hace falta: lo inclinado va con `beam`.
  add(b: Box, y: number, h: number, c: THREE.Color, kind = KIND.plain, seed = 0): void {
    const P = corners(b).map(([x, z]) => [x, z]); // (+,+) (+,-) (-,-) (-,+)
    const s = Math.sin(b.yaw);
    const k = Math.cos(b.yaw);
    const side = (i: number, j: number, n: number[], w: number, sd: number): void => {
      this.quad([[P[i][0], y, P[i][1]], [P[j][0], y, P[j][1]], [P[j][0], y + h, P[j][1]], [P[i][0], y + h, P[i][1]]], n, c, [[0, 0], [w, 0], [w, h], [0, h]], sd, kind);
    };
    side(3, 0, [s, 0, k], b.w, seed + 0.13);
    side(0, 1, [k, 0, -s], b.d, seed + 0.37);
    side(1, 2, [-s, 0, -k], b.w, seed + 0.59);
    side(2, 3, [-k, 0, s], b.d, seed + 0.83);
    const top = kind === KIND.wall ? KIND.plain : kind;
    this.quad([[P[3][0], y + h, P[3][1]], [P[0][0], y + h, P[0][1]], [P[1][0], y + h, P[1][1]], [P[2][0], y + h, P[2][1]]], [0, 1, 0], c, [[0, 0], [0, 0], [0, 0], [0, 0]], seed, top);
    if (y > 1) this.quad([[P[0][0], y, P[0][1]], [P[3][0], y, P[3][1]], [P[2][0], y, P[2][1]], [P[1][0], y, P[1][1]]], [0, -1, 0], c, [[0, 0], [0, 0], [0, 0], [0, 0]], seed, top);
  }
  // Barra de sección cuadrada entre dos puntos (cables, riostras).
  beam(a: THREE.Vector3, b: THREE.Vector3, t: number, c: THREE.Color, kind = KIND.plain): void {
    const d = b.clone().sub(a).normalize();
    const u = new THREE.Vector3().crossVectors(Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), d).normalize();
    const v = new THREE.Vector3().crossVectors(d, u);
    const at = (p: THREE.Vector3, i: number, j: number): number[] => p.clone().addScaledVector(u, (i * t) / 2).addScaledVector(v, (j * t) / 2).toArray();
    const ring = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (let k = 0; k < 4; k++) {
      const [i0, j0] = ring[k];
      const [i1, j1] = ring[(k + 1) % 4];
      const n = u.clone().multiplyScalar(i0 + i1).addScaledVector(v, j0 + j1).normalize();
      this.quad([at(a, i0, j0), at(a, i1, j1), at(b, i1, j1), at(b, i0, j0)], n.toArray(), c, [[0, 0], [0, 0], [0, 0], [0, 0]], 0, kind);
    }
  }
  mesh(mat: THREE.Material, name: string): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('fac', new THREE.Float32BufferAttribute(this.fac, 4));
    g.computeBoundingSphere();
    return Object.assign(new THREE.Mesh(g, mat), { name });
  }
}

const FACADE_PARS = /* glsl */ `
varying vec4 vFac;
vec3 facGlow = vec3(0.0);
float fHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float fBox(vec2 p, vec2 lo, vec2 hi, vec2 w) {
  vec2 a = smoothstep(lo - w, lo + w, p) * (1.0 - smoothstep(hi - w, hi + w, p));
  return a.x * a.y;
}
`;
const FACADE = /* glsl */ `
if (vFac.w > 1.5) {
  facGlow = diffuseColor.rgb * 0.9;
} else if (vFac.w < 0.5) {
  float seed = floor(vFac.z * 100.0 + 0.5) * 0.37;
  vec2 cell = vec2(2.9, 3.4);
  vec2 q = vFac.xy / cell;
  vec2 id = floor(q), f = fract(q);
  vec2 w = max(fwidth(q), vec2(1e-4)) * 0.7;
  float far = smoothstep(0.35, 0.9, max(w.x, w.y) * 1.4); // de lejos, el promedio: sin titilar
  float r = fHash(id + seed);
  float open = fBox(f, vec2(0.17, 0.27), vec2(0.83, 0.8), w);
  float frame = fBox(f, vec2(0.11, 0.21), vec2(0.89, 0.86), w) - open;
  float bar = open * (1.0 - smoothstep(0.02, 0.02 + w.x * 1.5, abs(f.x - 0.5)));
  float slab = 1.0 - smoothstep(0.045, 0.045 + w.y * 1.5, f.y);
  float lit = step(0.66, r);
  float tone = fHash(id * 1.7 + seed + 3.0);
  vec3 lamp = tone < 0.66 ? vec3(1.0, 0.72, 0.26) : (tone < 0.85 ? vec3(0.16, 0.72, 0.85) : vec3(1.0, 0.16, 0.48));
  lamp *= mix(0.62, 1.0, smoothstep(0.25, 0.7, f.y)) * (0.7 + 0.5 * fHash(id + seed + 8.0));
  vec3 wall = diffuseColor.rgb * (0.9 + 0.2 * fHash(vec2(id.y, seed)));
  if (vFac.y < 3.4) { // planta baja: persianas y vidrieras
    lit = step(0.45, r);
    open = fBox(f, vec2(0.08, 0.0), vec2(0.92, 0.78), w);
    frame = fBox(f, vec2(0.03, 0.0), vec2(0.97, 0.85), w) - open;
    bar = open * (1.0 - lit) * step(0.5, fract(f.y * 9.0)) * 0.6;
  }
  vec3 glass = mix(vec3(0.028, 0.024, 0.07), lamp, lit);
  vec3 c = mix(wall, glass, open);
  c = mix(c, vec3(0.03, 0.024, 0.06), max(max(frame, bar), slab * 0.8));
  diffuseColor.rgb = mix(c, wall * 0.72 + vec3(0.03, 0.022, 0.03), far);
  facGlow = lamp * lit * open * (1.0 - bar) * 0.95 * (1.0 - far) + vec3(0.09, 0.06, 0.05) * far;
}
`;
function facadeMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: false });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec4 fac;\nvarying vec4 vFac;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFac = fac;');
    sh.fragmentShader = FACADE_PARS + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FACADE}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += facGlow;');
  };
  m.customProgramCacheKey = () => 'kuro-facade';
  return m;
}

// ---- carteles ---------------------------------------------------------------------------------------------

const V_SIGNS = 16; // verticales de 128 x 512
const H_SIGNS = 16; // apaisados de 256 x 128
const ATLAS_W = 2048;
function signAtlas(): THREE.CanvasTexture {
  const r = rng(4242);
  const css = ['#ff2f8e', '#1fe0ee', '#ffe23a', '#ff5a3c'];
  const cv = document.createElement('canvas');
  cv.width = ATLAS_W;
  cv.height = 1024;
  const g = cv.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = '#120d20';
  g.fillRect(0, 0, ATLAS_W, 1024);
  g.lineJoin = g.lineCap = 'round';
  const panel = (x: number, y: number, w: number, h: number, k: number): string => {
    const c = css[k % css.length];
    const solid = k % 3 !== 1;
    g.fillStyle = solid ? c : '#1a1230';
    g.fillRect(x + 4, y + 4, w - 8, h - 8);
    g.strokeStyle = solid ? '#fff6ea' : c;
    g.lineWidth = 7;
    g.strokeRect(x + 13, y + 13, w - 26, h - 26);
    return solid ? '#1a1024' : c;
  };
  for (let k = 0; k < V_SIGNS; k++) {
    const ink = panel(k * 128, 0, 128, 512, k);
    g.strokeStyle = g.fillStyle = ink;
    const pic = k % 2 === 0;
    if (pic) icon(g, ICONS[(k / 2) % ICONS.length], k * 128 + 64, 78, 78);
    g.strokeStyle = ink;
    g.lineWidth = 11;
    for (let j = pic ? 1 : 0; j < 5; j++) glyph(g, k * 128 + 38, 42 + j * 90, 52, r);
  }
  for (let k = 0; k < H_SIGNS; k++) {
    const x = (k % 8) * 256;
    const y = 512 + Math.floor(k / 8) * 128;
    const ink = panel(x, y, 256, 128, k + 1);
    g.strokeStyle = g.fillStyle = ink;
    const pic = k % 2 === 1;
    if (pic) icon(g, ICONS[((k - 1) / 2) % ICONS.length], x + 62, y + 64, 74);
    g.strokeStyle = ink;
    g.lineWidth = 10;
    for (let j = pic ? 1.6 : 0; j < 4; j++) glyph(g, x + 34 + j * 52, y + 42, 38, r);
  }
  // Flecha doble de curva (apunta a la derecha) y tablero de bifurcación.
  g.fillStyle = '#17102a';
  g.fillRect(0, 768, 512, 256);
  g.strokeStyle = '#ff2f8e';
  g.lineWidth = 12;
  g.strokeRect(12, 780, 488, 232);
  g.fillStyle = '#ff2f8e';
  for (const x of [90, 240]) {
    g.beginPath();
    g.moveTo(x, 810); g.lineTo(x + 70, 810); g.lineTo(x + 160, 896); g.lineTo(x + 70, 982); g.lineTo(x, 982); g.lineTo(x + 90, 896);
    g.closePath();
    g.fill();
  }
  g.fillStyle = '#17102a';
  g.fillRect(512, 768, 256, 256);
  g.strokeStyle = g.fillStyle = '#1fe0ee';
  g.strokeRect(524, 780, 232, 232);
  g.beginPath();
  g.moveTo(560, 872); g.lineTo(640, 872); g.lineTo(640, 830); g.lineTo(724, 896); g.lineTo(640, 962); g.lineTo(640, 920); g.lineTo(560, 920);
  g.closePath();
  g.fill();
  g.fillStyle = '#241a3a'; // liso: cantos y dorsos
  g.fillRect(768, 768, 256, 256);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
type UV = [number, number, number, number]; // u0, v0, u1, v1
const px = (x: number, y: number, w: number, h: number): UV => [x / ATLAS_W, 1 - (y + h) / 1024, (x + w) / ATLAS_W, 1 - y / 1024];
const uvV = (k: number): UV => px(k * 128, 0, 128, 512);
const uvH = (k: number): UV => px((k % 8) * 256, 512 + Math.floor(k / 8) * 128, 256, 128);
const UV_CURVE = px(0, 768, 512, 256);
const UV_FORK = px(512, 768, 256, 256);
const UV_FLAT = px(840, 840, 64, 64);
// Publicidades (posterAtlas, otra textura del mismo tamaño).
const uvWide = (k: number): UV => px((k % 4) * 512, Math.floor(k / 4) * 256, 512, 256);
const uvTall = (k: number): UV => px(k * 256, 512, 256, 512);
const UV_POSTER_FLAT = px(1880, 700, 64, 64);

// Tableros fusionados: caja fina con el dibujo en el frente (+Z) y, si `both`, también atrás.
class Signs {
  private flat: UV;
  constructor(flat: UV = UV_FLAT) {
    this.flat = flat;
  }
  pos: number[] = [];
  uv: number[] = [];
  halo: { pos: number[]; uv: number[]; col: number[] } = { pos: [], uv: [], col: [] };
  add(x: number, y: number, z: number, yaw: number, w: number, h: number, t: number, uv: UV, both = false, mirror = false): void {
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    const v = (a: number, b: number, c: number): number[] => new THREE.Vector3((a * w) / 2, (b * h) / 2, (c * t) / 2).applyMatrix4(m).toArray();
    const face = (p: number[][], q: UV, flip = false): void => {
      const [u0, v0, u1, v1] = flip ? [q[2], q[1], q[0], q[3]] : q;
      const c = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        this.pos.push(...p[k]);
        this.uv.push(...c[k]);
      }
    };
    face([v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1)], uv, mirror);
    face([v(1, -1, -1), v(-1, -1, -1), v(-1, 1, -1), v(1, 1, -1)], both ? uv : this.flat);
    face([v(1, -1, 1), v(1, -1, -1), v(1, 1, -1), v(1, 1, 1)], UV_FLAT);
    face([v(-1, -1, -1), v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1)], UV_FLAT);
    face([v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1), v(-1, 1, -1)], UV_FLAT);
    face([v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1)], UV_FLAT);
  }
  // ¿Hay algún tablero a menos de `r` m?
  near(x: number, z: number, r: number): boolean {
    for (let i = 0; i < this.pos.length; i += 108) if (Math.hypot(this.pos[i] - x, this.pos[i + 2] - z) < r) return true;
    return false;
  }
  // Resplandor: lámina aditiva más grande que el tablero, en su mismo plano.
  glow(x: number, y: number, z: number, yaw: number, w: number, h: number, color: number): void {
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    const c = new THREE.Color(color);
    const p = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      this.halo.pos.push(...new THREE.Vector3((p[k][0] * w) / 2, (p[k][1] * h) / 2, 0).applyMatrix4(m).toArray());
      this.halo.uv.push((p[k][0] + 1) / 2, (p[k][1] + 1) / 2);
      this.halo.col.push(c.r, c.g, c.b);
    }
  }
}
const SIGN_COLORS = [NEON.pink, NEON.cyan, NEON.yellow, 0xff5a3c];

// ---- modelos ----------------------------------------------------------------------------------------------

// De noche, lo muy saturado y claro de la textura (neones, faroles, vidrieras) se ve encendido.
// `tint` lleva el resto de la pieza a los violetas de la noche; `glow` = cuánto brilla lo encendido.
// `sat` sube la saturación. `flat` acerca lo apagado a un color parejo (menos líneas de tinta); `swizzle` cambia el orden de los canales.
function lightUp(p: Piece, { tint, glow, base = 0, flat = 0, sat = 1, swizzle = 'rgb' }: Look): void {
  if (p.mat.userData.kuroLit) return;
  p.mat.userData.kuroLit = true;
  p.mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
vec3 kGlow;
{
  vec3 c = diffuseColor.${swizzle};
  float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
  float vivid = smoothstep(0.3, 0.5, hi - lo) * smoothstep(0.35, 0.6, hi);
  float cream = smoothstep(0.62, 0.8, c.r) * smoothstep(0.5, 0.68, c.g);
  float on = max(vivid, cream * 0.8);
  kGlow = c * on * ${glow.toFixed(2)};
  c = max(vec3(0.0), mix(vec3(dot(c, vec3(0.3, 0.6, 0.1))), c, ${sat.toFixed(2)}));
  diffuseColor.rgb = mix(mix(c, vec3(0.3), ${flat.toFixed(2)}) * vec3(${tint}), c, on);
  kGlow += diffuseColor.rgb * ${base.toFixed(2)};
}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += kGlow;');
  };
  p.mat.customProgramCacheKey = () => `kuro-lit|${tint}|${glow}|${base}|${flat}|${sat}|${swizzle}`;
  p.mat.needsUpdate = true;
}

// Copias de una pieza con otra luz. Se guardan: los niveles de detalle se calculan una sola vez por pieza.
interface Look { tint: string; glow: number; base?: number; flat?: number; sat?: number; swizzle?: string }
const variants = new Map<string, Piece>();
function variant(p: Piece, look: Look): Piece {
  const key = `${p.name}|${JSON.stringify(look)}`;
  let v = variants.get(key);
  if (!v) {
    const mat = p.mat.clone();
    mat.userData = {};
    variants.set(key, (v = { ...p, mat }));
    lightUp(v, look);
  }
  return v;
}

// ---- escena -----------------------------------------------------------------------------------------------

export async function createKuroScenery(track: Track, rig: SceneryRig, onPiece?: (k: number) => void): Promise<Scenery> {
  patchHeightFog();
  let done = 0;
  const loaded = await Promise.all(PIECES.map((n) => loadPiece(`kuro/${n}`).then((p) => {
    onPiece?.(++done / PIECES.length);
    return p;
  })));
  const P = Object.fromEntries(PIECES.map((n, i) => [n, loaded[i]])) as Record<(typeof PIECES)[number], Piece>;
  lightUp(P.templo, { tint: '3.4, 0.75, 0.8', glow: 1.5, base: 0.45 });
  lightUp(P.puerta, { tint: '0.9, 0.85, 1.0', glow: 0.8 });
  lightUp(P.expendedora, { tint: '0.9, 0.85, 1.0', glow: 0.8 });
  lightUp(P.tanque, { tint: '0.95, 0.6, 0.8', glow: 0.85 });
  const HOUSES = ['1.05, 0.42, 0.5', '0.35, 0.68, 0.85', '0.95, 0.66, 0.42'].map((tint) => variant(P.fachada, { tint, glow: 0.95, flat: 0.45 }));
  // Los puestos llevan luz propia y colores más fuertes: están pegados a la calle, sin muro delante.
  const STALLS = [['rgb', '1.7, 1.2, 1.1'], ['bgr', '1.35, 1.1, 1.6'], ['rgb', '1.9, 1.45, 0.75']].map(([swizzle, tint]) => variant(P.puesto_a, { tint, glow: 1.0, base: 0.55, sat: 2.1, swizzle }));
  (P.templo.mat as THREE.MeshToonMaterial).fog = false; // hito: se recorta contra el cielo desde lejos
  const group = new THREE.Group();
  const main = track.branches[0];
  const terrain = getKuroTerrain(track);
  const space = createSpace(track);
  const r = rng(90210);
  const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const facade = facadeMaterial();
  const atlas = signAtlas();
  const signs = new Signs();
  const posters = new Signs(UV_POSTER_FLAT);
  const taken: Box[] = []; // plantas ocupadas
  // Garajes de donde sale el camión de reparto (stunts.ts), a los dos lados.
  for (const h of track.hazards) for (const side of [1, -1]) taken.push({ x: h.x + h.tz * side * (h.half + 5.9), z: h.z - h.tx * side * (h.half + 5.9), yaw: Math.atan2(h.tx, h.tz), w: 7.8, d: 7 });
  const at = (s: number): TrackSample => main.samples[((Math.round((s / main.length) * main.samples.length) % main.samples.length) + main.samples.length) % main.samples.length];
  const seat = (b: Box): number => Math.min(terrain.heightAt(b.x, b.z), ...corners(b).map(([x, z]) => terrain.heightAt(x, z))) - 0.4;
  const yawTo = (dx: number, dz: number): number => Math.atan2(dx, dz); // el frente (+Z) mira hacia (dx, dz)
  const col = (hex: number): THREE.Color => new THREE.Color(hex);
  const IRON = col(0x2a2542);
  const CONCRETE = col(0x5b5180);

  // Mallas por manzana de 170 m, para que lo que queda atrás no se dibuje.
  const blocks = new Map<string, Boxes>();
  const block = (x: number, z: number): Boxes => {
    const key = `${Math.floor(x / 170)},${Math.floor(z / 170)}`;
    return blocks.get(key) ?? blocks.set(key, new Boxes()).get(key)!;
  };

  const layers = {
    templo: new Layer(P.templo, { outline: false, shadow: false }),
    puerta: new Layer(P.puerta, { outline: false, shadow: false }),
    expendedora: new Layer(P.expendedora, { outline: false, loose: 1, lod: true, l1: 35, l2: 80, shadow: false }),
    tanque: new Layer(P.tanque, { outline: false, loose: 1, lod: true, l1: 45, l2: 100, shadow: false }),
  };

  const houses = HOUSES.map((p) => new Layer(p, { outline: false, loose: 1, lod: true, l1: 75, l2: 170, reach: 16 }));
  const food = STALLS.map((p) => new Layer(p, { outline: false, loose: 1, lod: true, l1: 35, l2: 80 }));
  const steam: SmokeSource[] = [];
  // Cartel al azar que no esté ya a la vista: el mismo dibujo no se repite a menos de 140 m.
  const used: { k: string; x: number; z: number }[] = [];
  const freshSign = (kind: string, n: number, x: number, z: number): number => {
    let k = 0;
    for (let t = 0; t < 40; t++) {
      k = Math.floor(r() * n);
      if (!used.some((u) => u.k === kind + k && Math.hypot(u.x - x, u.z - z) < 140 - t * 3)) break;
    }
    used.push({ k: kind + k, x, z });
    return k;
  };

  // Tren elevado: corredor recto de este a oeste, por encima de todo.
  const RAIL = { z: -28, y: 33, x0: -330, x1: 390 };
  const railCap = (b: Box): number => (Math.abs(b.z - RAIL.z) < 5 + Math.hypot(b.w, b.d) / 2 ? RAIL.y - 4 : Infinity);

  // Templo: sobre un basamento, visible desde las azoteas y la recta.
  const TEMPLE = { x: -70, z: -62, h: 58 };
  {
    const b: Box = { x: TEMPLE.x, z: TEMPLE.z, yaw: 0, w: 30, d: 30 };
    if (space.ceiling(b, 1) === Infinity) {
      const y = seat(b);
      block(b.x, b.z).add(b, y, 4, CONCRETE);
      layers.templo.add(b.x, y + 4, b.z, 0.4, TEMPLE.h);
      taken.push({ ...b, w: 40, d: 40 });
    }
  }

  // ---- mercado: puerta, puestos y farolitos ----
  const MARKET: [number, number] = [236, 452];
  {
    const sm = at(244);
    const sx = 33;
    const ok = space.free({ x: sm.x, z: sm.z, yaw: 0, w: 1, d: 1 }, 40, 41);
    if (ok) layers.puerta.add(sm.x, Math.min(terrain.heightAt(...lateralPt(sm, 11)), terrain.heightAt(...lateralPt(sm, -11))) - 0.1, sm.z, yawTo(-sm.tx, -sm.tz), sx, 27, 24);
    for (const lat of [-11.5, 11.5]) {
      const [x, z] = lateralPt(sm, lat);
      taken.push({ x, z, yaw: 0, w: 6, d: 6 });
    }
  }
  // Vereda a la altura de la calle en los tramos sin muro: antes los puestos quedaban hundidos.
  const DECK = 5.6;
  const streets = track.edges.filter((e) => e.style === 'curb' && !e.route).map((e) => e.s);
  const isOpen = (s: number): boolean => streets.some(([a, b]) => s >= a && s < b);
  const deckY = (sm: TrackSample, side: number): number => sm.y - side * (sm.w / 2 + EDGE) * Math.tan(sm.bank) + 0.02;
  for (const [s0, s1] of streets) for (let s = s0; s < s1; s += 4) for (const side of [1, -1]) {
    const [p, q] = [at(s), at(Math.min(s1, s + 4))];
    const [ax, az] = lateralPt(p, side * (p.w / 2 + EDGE + DECK / 2));
    const [bx, bz] = lateralPt(q, side * (q.w / 2 + EDGE + DECK / 2));
    const b: Box = { x: (ax + bx) / 2, z: (az + bz) / 2, yaw: yawTo(-side * p.tz, side * p.tx), w: Math.hypot(bx - ax, bz - az) + 0.25, d: DECK };
    const y = Math.min(deckY(p, side), deckY(q, side));
    if (!space.free(b, y - 1, y + 1, -0.12)) continue;
    const low = Math.min(...corners(b).map(([x, z]) => terrain.heightAt(x, z))) - 0.3;
    block(b.x, b.z).add(b, low, y - low, col(Math.floor(s / 4) % 2 ? 0x453b68 : 0x3f3560));
  }
  let turn = 0;
  const stalls = (from: number, to: number, step: number): void => {
    for (let s = from; s < to; s += step) {
      const sm = at(s);
      for (const side of [1, -1]) {
        const k = r();
        const stall = k < 0.68;
        const size = stall ? [6.6, 4.4] : [3.8, 1.5];
        const lat = side * (sm.w / 2 + EDGE + 0.8 + size[1] / 2);
        const [x, z] = lateralPt(sm, lat);
        const b: Box = { x, z, yaw: yawTo(-side * sm.tz, side * sm.tx), w: size[0], d: size[1] };
        const y = isOpen(s) ? deckY(sm, side) : seat(b) + 0.35;
        if (!space.free(b, y, y + 6) || taken.some((o) => boxesTouch(o, b))) continue;
        if (stall) food[turn++ % food.length].add(x, y, z, b.yaw, 6.6);
        else layers.expendedora.add(x, y, z, b.yaw, 3.8);
        if (stall && turn % 3 === 0) steam.push({ x, y: y + 4.6, z, r: 0.4 });
        taken.push(b);
      }
    }
  };
  stalls(MARKET[0] + 14, MARKET[1], 8.5);
  stalls(505, 655, 11);
  stalls(40, 166, 14);

  const lanterns: { p: THREE.Vector3; c: number }[] = [];
  const cable = (a: THREE.Vector3, b: THREE.Vector3, sag: number, out: Boxes, n = 8, t = 0.09): THREE.Vector3[] => {
    const pts = Array.from({ length: n + 1 }, (_, i) => {
      const k = i / n;
      const p = a.clone().lerp(b, k);
      p.y -= sag * 4 * k * (1 - k);
      return p;
    });
    for (let i = 0; i < n; i++) out.beam(pts[i], pts[i + 1], t, col(0x141022));
    return pts;
  };
  for (let s = MARKET[0] + 24; s < MARKET[1]; s += 19) {
    const sm = at(s);
    const ends = [1, -1].map((side) => {
      const [x, z] = lateralPt(sm, side * (sm.w / 2 + EDGE + 0.45));
      return { x, z };
    });
    if (ends.some((e) => !space.free({ ...e, yaw: 0, w: 0.3, d: 0.3 }, sm.y, sm.y + 8, 0.1))) continue;
    const out = block(sm.x, sm.z);
    for (const e of ends) out.add({ ...e, yaw: 0, w: 0.28, d: 0.28 }, terrain.heightAt(e.x, e.z) - 0.4, sm.y + 8.4 - terrain.heightAt(e.x, e.z), IRON);
    const pts = cable(new THREE.Vector3(ends[0].x, sm.y + 7.8, ends[0].z), new THREE.Vector3(ends[1].x, sm.y + 7.8, ends[1].z), 1.1, out, 10);
    pts.slice(1, -1).forEach((p, i) => lanterns.push({ p: p.clone().setY(p.y - 0.55), c: i % 2 ? NEON.yellow : NEON.pink }));
  }

  // ---- cartel gigante del salto: marco con pantallas que el kart atraviesa en el aire ----
  const ads = adsTexture(rng(77));
  const screenMat = screenMaterial(ads);
  const jump = track.branches.find((b) => b.id === 'cartel');
  if (jump?.holes[0]) {
    const [h0, h1] = jump.holes[0];
    const sm = jump.samples[Math.min(jump.samples.length - 1, Math.round(((h0 + h1) / 2 + 6) / (jump.length / (jump.samples.length - 1))))];
    const lipY = Math.max(...jump.samples.filter((q) => Math.abs(q.s - h0) < 4).map((q) => q.y));
    const yaw = yawTo(-sm.tx, -sm.tz);
    const half = 10; // semiancho del hueco
    const base = lipY - 1;
    const open = lipY + 11; // borde de arriba del hueco
    const W = 9;
    const place = (lat: number, y: number, w: number, h: number, slot: number): void => {
      const [x, z] = lateralPt(sm, lat);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), screenMat);
      m.geometry.setAttribute('slot', new THREE.Float32BufferAttribute([slot, slot, slot, slot], 1));
      m.position.set(x - sm.tx * 0.75, y, z - sm.tz * 0.75);
      m.rotation.y = yaw;
      m.name = 'screen';
      group.add(m);
      block(x, z).add({ x, z, yaw, w: w + 0.8, d: 1.2 }, y - h / 2 - 0.4, h + 0.8, IRON);
    };
    place(half + W / 2, base + (open - base) / 2, W, open - base, 0);
    place(-half - W / 2, base + (open - base) / 2, W, open - base, 1);
    place(0, open + 4, 2 * (half + W), 7, 2);
    for (const lat of [half + 1.2, half + W - 1.2, -half - 1.2, -half - W + 1.2]) {
      const [x, z] = lateralPt(sm, lat);
      const y0 = terrain.heightAt(x, z) - 0.5;
      const out = block(x, z);
      const b: Box = { x, z, yaw, w: 1, d: 1 };
      if (!space.free(b, y0, base, 0.2)) continue;
      out.add(b, y0, base - y0, IRON);
      for (let y = y0 + 1; y + 6 < base; y += 6) {
        const [x2, z2] = lateralPt(sm, lat + (Math.abs(lat) < half + 3 ? 1 : -1) * Math.sign(lat) * (W - 2.4));
        out.beam(new THREE.Vector3(x, y, z), new THREE.Vector3(x2, y + 6, z2), 0.35, IRON);
      }
      taken.push(b);
    }
    const [cx, cz] = lateralPt(sm, 0);
    taken.push({ x: cx, z: cz, yaw, w: 2 * (half + W) + 4, d: 10 });
    // El foso queda abierto: ahí abajo no hay edificios altos.
    const mid = jump.samples[Math.round((h0 + h1) / 2 / (jump.length / (jump.samples.length - 1)))];
    taken.push({ x: mid.x, z: mid.z, yaw, w: 24, d: h1 - h0 });
  }

  // ---- meta ----
  {
    const sm = track.samples[0];
    const yaw = yawTo(-sm.tx, -sm.tz);
    const half = sm.w / 2 + EDGE + 1;
    const out = block(sm.x, sm.z);
    for (const lat of [half, -half]) {
      const [x, z] = lateralPt(sm, lat);
      out.add({ x, z, yaw, w: 1.5, d: 1.5 }, terrain.heightAt(x, z) - 0.5, 13, CONCRETE);
      out.add({ x, z, yaw, w: 1.7, d: 1.7 }, 3, 0.35, col(NEON.pink), KIND.glow);
      out.add({ x, z, yaw, w: 1.7, d: 1.7 }, 5, 0.35, col(NEON.cyan), KIND.glow);
      taken.push({ x, z, yaw, w: 3, d: 3 });
    }
    out.add({ x: sm.x, z: sm.z, yaw, w: half * 2 + 3, d: 1.7 }, 7.6, 3.6, IRON);
    out.add({ x: sm.x, z: sm.z, yaw, w: half * 2 + 4, d: 2.1 }, 11.2, 0.5, col(0x4a3f74));
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 128;
    const g = cv.getContext('2d') as CanvasRenderingContext2D;
    g.fillStyle = '#120b22';
    g.fillRect(0, 0, 1024, 128);
    g.fillStyle = '#f3ecdf';
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) {
      g.fillRect(i * 32, j * 32, 32, 32);
      g.fillRect(864 + i * 32, j * 32, 32, 32);
    }
    g.font = '900 italic 104px "Arial Black", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ff2f8e';
    g.fillText('KURO CITY', 518, 72, 660);
    g.fillStyle = '#e9ffff';
    g.fillText('KURO CITY', 511, 66, 660);
    const board = new THREE.CanvasTexture(cv);
    board.colorSpace = THREE.SRGBColorSpace;
    board.anisotropy = 8;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(half * 2 + 1.6, 3), new THREE.MeshBasicMaterial({ map: board }));
    for (const dir of [1, -1]) {
      const f = face.clone();
      f.position.set(sm.x - sm.tx * 0.88 * dir, 9.4, sm.z - sm.tz * 0.88 * dir);
      f.rotation.y = dir > 0 ? yaw : yaw + Math.PI;
      f.name = 'finish-board';
      group.add(f);
    }
  }

  // ---- flechas de curva y de bifurcación ----
  track.branches.forEach((br: Branch, bi) => {
    const ds = br.length / (br.closed ? br.samples.length : br.samples.length - 1);
    for (const { i0, i1, dir } of tightCurves(br)) {
      const len = (i1 - i0) * ds;
      const count = THREE.MathUtils.clamp(Math.round(len / 16), 3, 6);
      const side = -dir;
      for (let c = 0; c < count; c++) {
        const i = Math.round(i0 - 4 / ds + ((0.8 * len + 4) / ds) * (c / (count - 1)));
        if (i < 0 || i >= br.samples.length) continue;
        const sm = br.samples[i];
        const edge = sm.w / 2 + EDGE;
        const [x, z] = lateralPt(sm, side * (edge + 1.5));
        const top = sm.y - side * edge * Math.tan(sm.bank);
        const b: Box = { x, z, yaw: 0, w: 2.2, d: 2.2 };
        if (!space.free({ ...b, w: 0.6, d: 0.6 }, top - 1, top + 4, 0.6)) continue;
        const yaw = yawTo(-sm.tx - side * sm.tz * 0.6, -sm.tz + side * sm.tx * 0.6);
        signs.add(x, top + 2.3, z, yaw, 3.6, 1.8, 0.2, UV_CURVE, false, dir > 0);
        const foot = sm.y > 5 ? top - 1 : Math.min(terrain.heightAt(x, z), top) - 0.3;
        block(x, z).add({ x, z, yaw, w: 0.3, d: 0.15 }, foot, top + 1.5 - foot, IRON);
        if (sm.y > 5) block(x, z).beam(new THREE.Vector3(x, top - 0.8, z), new THREE.Vector3(...((): [number, number, number] => { const [ex, ez] = lateralPt(sm, side * (edge - 0.1)); return [ex, top - 0.8, ez]; })()), 0.3, IRON);
        taken.push(b);
      }
    }
    if (bi === 0) return;
    const sm = at(br.from - 45);
    const edge = sm.w / 2 + EDGE;
    const [x, z] = lateralPt(sm, -(edge + 1.6)); // las rutas salen a la derecha
    const top = sm.y + edge * Math.tan(sm.bank);
    if (!space.free({ x, z, yaw: 0, w: 0.5, d: 0.5 }, top, top + 6, 0.4)) return;
    signs.add(x, top + 5, z, yawTo(-sm.tx, -sm.tz), 3, 3, 0.25, UV_FORK);
    const foot = sm.y > 5 ? top - 1 : terrain.heightAt(x, z) - 0.3;
    block(x, z).add({ x, z, yaw: 0, w: 0.35, d: 0.35 }, foot, top + 4 - foot, IRON);
    taken.push({ x, z, yaw: 0, w: 3, d: 3 });
  });

  // ---- canal: desagüe lleno a los dos lados de la calle, con caños y puentecitos ----
  const CANAL: [number, number] = [1640, 1832];
  const GREEN = 0x3dff9a;
  const fogColor = { value: new THREE.Color(HAZE) };
  const water = canalMaterial(fogColor);
  {
    const WIDE = 8;
    const pos: number[] = [];
    const uv: number[] = [];
    const STEP = 4;
    const open = (sm: TrackSample): boolean => !main.samples.some((o) => Math.abs(o.s - sm.s) > 60 && Math.abs(o.y - sm.y) < 7 && Math.hypot(o.x - sm.x, o.z - sm.z) < sm.w / 2 + EDGE + WIDE + o.w / 2 + EDGE + 1);
    for (const side of [1, -1]) {
      const section = (s: number): { a: THREE.Vector3; b: THREE.Vector3; sm: TrackSample } => {
        const sm = at(s);
        const e = sm.w / 2 + EDGE;
        const y = sm.y - side * e * Math.tan(sm.bank) - 0.12; // bajo el cordón: se ve entre la baranda
        const [ax, az] = lateralPt(sm, side * (e + 0.02));
        const [bx, bz] = lateralPt(sm, side * (e + WIDE));
        return { a: new THREE.Vector3(ax, y, az), b: new THREE.Vector3(bx, y, bz), sm };
      };
      for (let s = CANAL[0], i = 0; s < CANAL[1]; s += STEP, i++) {
        const p = section(s);
        const q = section(s + STEP);
        if (!open(p.sm) || !open(q.sm)) continue;
        const quad = side > 0 ? [p.a, q.a, q.b, p.a, q.b, p.b] : [p.a, q.b, q.a, p.a, p.b, q.b];
        for (const v of quad) {
          pos.push(v.x, v.y, v.z);
          uv.push(v === p.a || v === q.a ? 0 : WIDE, v === p.a || v === p.b ? s : s + STEP);
        }
        // Borde de afuera, hasta el suelo.
        const mid = p.b.clone().add(q.b).multiplyScalar(0.5);
        const yaw = yawTo(-side * p.sm.tz, side * p.sm.tx);
        const len = p.b.distanceTo(q.b) + 0.3;
        const out = block(mid.x, mid.z);
        const edge: Box = { x: mid.x, z: mid.z, yaw, w: len, d: 0.7 };
        const top = Math.max(p.b.y, q.b.y) + 0.45;
        out.add(edge, GROUND_Y - 0.4, top - GROUND_Y + 0.4, CONCRETE);
        out.add({ ...edge, d: 0.3 }, top, 0.14, col(GREEN), KIND.glow);
        taken.push({ x: (p.a.x + mid.x) / 2, z: (p.a.z + mid.z) / 2, yaw, w: len, d: WIDE });
        // Caño que descarga.
        if (i % 9 === (side > 0 ? 3 : 7)) {
          const n = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
          out.add({ x: mid.x, z: mid.z, yaw, w: 3, d: 1.6 }, top, 2.3, IRON);
          const mouth = mid.clone().addScaledVector(n, 0.4).setY(top + 1.3);
          out.beam(mouth, mouth.clone().addScaledVector(n, 1), 1.3, col(0x4a3f74));
          const fall = mouth.clone().addScaledVector(n, 1.05);
          out.add({ x: fall.x, z: fall.z, yaw, w: 0.9, d: 0.25 }, mid.y - 0.1, top + 1.5 - mid.y, col(0x2fae86), KIND.glow);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    group.add(Object.assign(new THREE.Mesh(g, water), { name: 'canal' }));
    // Un puentecito cada ~60 m, corrido hasta donde no lo cruce ninguna otra calle a su altura.
    const clear = (sm: TrackSample): boolean => open(sm) && !main.samples.some((o) => Math.abs(o.s - sm.s) > 60 && o.y > sm.y - 2 && o.y < sm.y + 16 && Math.hypot(o.x - sm.x, o.z - sm.z) < sm.w / 2 + EDGE + WIDE + o.w / 2 + EDGE + 3);
    for (const s0 of [1660, 1730, 1790]) {
      const sm = [0, 8, 16, 24, 32].map((d) => at(s0 + d)).find(clear);
      if (!sm) continue;
      const e = sm.w / 2 + EDGE;
      const yaw = yawTo(-sm.tx, -sm.tz);
      const y = sm.y + e * Math.abs(Math.tan(sm.bank)) + 5.6;
      const half = e + WIDE;
      const out = block(sm.x, sm.z);
      const deck: Box = { x: sm.x, z: sm.z, yaw, w: half * 2 + 2, d: 2.6 };
      out.add(deck, y, 0.5, CONCRETE);
      out.add({ ...deck, d: 2.7 }, y + 0.12, 0.2, col(GREEN), KIND.glow);
      for (const k of [1.2, -1.2]) {
        const c = { ...deck, x: sm.x - sm.tx * k, z: sm.z - sm.tz * k, d: 0.12 };
        out.add(c, y + 1.4, 0.14, IRON);
        for (let l = -half; l <= half; l += 3.2) {
          const [x, z] = lateralPt(sm, l);
          out.add({ x: x - sm.tx * k, z: z - sm.tz * k, yaw, w: 0.14, d: 0.12 }, y + 0.5, 0.95, IRON);
        }
      }
      for (const l of [half + 0.2, -half - 0.2]) {
        const [x, z] = lateralPt(sm, l);
        out.add({ x, z, yaw, w: 1.2, d: 1.8 }, GROUND_Y - 0.4, y - GROUND_Y + 0.4, CONCRETE);
      }
      const k = freshSign('h', H_SIGNS, sm.x, sm.z);
      signs.add(sm.x - sm.tx * 1.5, y + 1.6, sm.z - sm.tz * 1.5, yaw, 5, 2.5, 0.25, uvH(k));
      signs.glow(sm.x - sm.tx * 1.8, y + 1.6, sm.z - sm.tz * 1.8, yaw, 9, 7, SIGN_COLORS[(k + 1) % 4]);
    }
  }

  // ---- pasillo: arcos de neón, toldos, cables, carteles colgantes y vapor ----
  {
    const br = track.branches.find((b) => b.id === 'pasillo');
    const TOLDO = [0xd83a6e, 0x2a9aa8, 0xd89a2a].map(col);
    for (let s = 14, i = 0; br && s < br.length - 12; s += 8.5, i++) {
      const sm = br.samples[Math.round((s / br.length) * (br.samples.length - 1))];
      const e = sm.w / 2 + EDGE;
      const yaw = yawTo(-sm.tx, -sm.tz);
      const out = block(sm.x, sm.z);
      const feet = [1, -1].map((k) => lateralPt(sm, k * (e + 0.35)));
      if (feet.some(([x, z]) => !space.free({ x, z, yaw, w: 0.3, d: 0.3 }, sm.y, sm.y + 7, 0.1))) continue;
      if (i % 2 === 0) {
        const c = col(i % 4 ? NEON.pink : NEON.cyan);
        for (const [x, z] of feet) {
          out.add({ x, z, yaw, w: 0.4, d: 0.4 }, sm.y - 1.4, 8.2, IRON);
          out.add({ x, z, yaw, w: 0.2, d: 0.5 }, sm.y + 0.9, 5.4, c, KIND.glow);
        }
        out.add({ x: sm.x, z: sm.z, yaw, w: e * 2 + 1.1, d: 0.4 }, sm.y + 6.4, 0.4, IRON);
        out.add({ x: sm.x, z: sm.z, yaw, w: e * 2 + 0.6, d: 0.5 }, sm.y + 6.2, 0.2, c, KIND.glow);
        if (i % 4 === 2) {
          const k = freshSign('h', H_SIGNS, sm.x, sm.z);
          signs.add(sm.x, sm.y + 5.3, sm.z, yaw, 3.4, 1.7, 0.2, uvH(k));
        }
        steam.push({ x: feet[(i / 2) % 2][0], y: sm.y + 0.2, z: feet[(i / 2) % 2][1], r: 0.5 });
      } else {
        for (const k of [1, -1]) {
          const [x, z] = lateralPt(sm, k * (e - 0.6));
          const face = yawTo(-k * sm.tz, k * sm.tx);
          const c = TOLDO[(i + (k > 0 ? 0 : 1)) % 3];
          out.add({ x, z, yaw: face, w: 5.4, d: 2.6 }, sm.y + 4.7, 0.12, c);
          const [vx, vz] = lateralPt(sm, k * (e - 1.9));
          out.add({ x: vx, z: vz, yaw: face, w: 5.4, d: 0.1 }, sm.y + 4.3, 0.5, c);
        }
        cable(new THREE.Vector3(feet[0][0], sm.y + 7.6, feet[0][1]), new THREE.Vector3(feet[1][0], sm.y + 6.9, feet[1][1]), 0.6, out, 5, 0.07);
      }
    }
  }

  // ---- frentes con relieve: cornisas, balcones, aires, caños, toldos y publicidades ----
  // Va con su propio azar, para no mover el resto de la ciudad.
  const fr = rng(5113);
  const ACCENT = [0xd83a6e, 0x2a9aa8, 0xd89a2a, 0x7a55c8, 0x3a8f6a].map(col);
  const METAL = col(0x8a80b0);
  const CELL_W = 2.9; // la misma grilla de ventanas que FACADE
  const CELL_H = 3.4;
  // `q`: cara (cuartos de vuelta desde el frente); `reach`: m libres delante; `roadY`: altura de la calle que la mira.
  const relief = (b: Box, q: number, y: number, top: number, wall: THREE.Color, reach: number, roadY: number, seesRoad: boolean): void => {
    const yaw = b.yaw + (q * Math.PI) / 2;
    const [w, d] = q % 2 ? [b.d, b.w] : [b.w, b.d];
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const out = block(b.x, b.z);
    const put = (u: number, h0: number, bw: number, bd: number, bh: number, color: THREE.Color, kind = KIND.plain, seed = 0): void => {
      const v = d / 2 + bd / 2 - 0.05;
      out.add({ x: b.x + u * c + v * s, z: b.z - u * s + v * c, yaw, w: bw, d: bd }, h0, bh, color, kind, seed);
    };
    const trim = wall.clone().multiplyScalar(0.62);
    const light = wall.clone().multiplyScalar(1.35);
    const cols = Math.floor(w / CELL_W);
    const u0 = (i: number): number => -w / 2 + (i + 0.5) * CELL_W;
    const lo = Math.max(1, Math.ceil((roadY - 5 - y) / CELL_H)); // solo lo que se ve desde la calle
    const hi = Math.min(Math.floor((top - y) / CELL_H - 0.4), Math.floor((roadY + 26 - y) / CELL_H));
    put(0, top - 0.75, w + 0.5, 0.45, 0.55, light); // cornisa
    if (lo === 1) put(0, y + CELL_H - 0.12, w + 0.1, 0.35, 0.32, trim);
    for (const k of [-1, 1]) put(k * (w / 2 - 0.2), y, 0.4, 0.22, top - y - 0.8, trim);
    if (hi <= lo) return;
    // Publicidad: el tablero ocupa unos pisos; lo demás se acomoda alrededor.
    let free0 = 1e9;
    let free1 = -1e9;
    const pick2 = fr();
    if (seesRoad && pick2 < 0.5 && w > 9) {
      const tall = pick2 < 0.17 && top - Math.max(y + 4, roadY + 2) > 12;
      const k = freshSign(tall ? 'pt' : 'pw', tall ? TALL_ADS : WIDE_ADS, b.x, b.z);
      const pw = tall ? Math.min(5.4, w * 0.5) : Math.min(11, w * 0.86);
      const ph = tall ? pw * 2 : pw / 2;
      const base = Math.max(y + 4.2, roadY + 2.6);
      if (base + ph < top - 0.9) {
        const y0 = base + fr() * Math.min(5, top - 0.9 - base - ph);
        const u = tall ? (fr() < 0.5 ? -1 : 1) * (w / 2 - pw / 2 - 0.6) : 0;
        const v = d / 2 + 0.42;
        const at3 = (vv: number): [number, number] => [b.x + u * c + vv * s, b.z - u * s + vv * c];
        const [px3, pz3] = at3(v);
        put(u, y0 - 0.22, pw + 0.44, 0.36, ph + 0.44, IRON);
        posters.add(px3, y0 + ph / 2, pz3, yaw, pw, ph, 0.16, tall ? uvTall(k) : uvWide(k));
        const [gx, gz] = at3(v + 0.3);
        signs.glow(gx, y0 + ph / 2, gz, yaw, pw * 1.5, ph * 1.6, SIGN_COLORS[k % 4]);
        // Lámparas sobre brazos, arriba del tablero.
        for (let u2 = -pw / 2 + 1; u2 < pw / 2; u2 += 2.4) put(u + u2, y0 + ph + 0.3, 0.7, Math.min(reach, 0.95), 0.14, col(0xffe9b0), KIND.glow);
        free0 = y0 - 1;
        free1 = y0 + ph + 1;
      }
    }
    const clear = (h0: number, h1: number): boolean => h1 < free0 || h0 > free1;
    const style = Math.floor(fr() * 4);
    const accent = ACCENT[Math.floor(fr() * ACCENT.length)];
    if (style === 0 && reach > 0.9) {
      // Balcones corridos de a dos ventanas.
      const from = Math.floor(fr() * 2);
      for (let j = lo; j < hi; j++) for (let i = from; i + 1 < cols; i += 3) {
        const h0 = y + j * CELL_H;
        if (!clear(h0, h0 + 1.2)) continue;
        const u = (u0(i) + u0(i + 1)) / 2;
        put(u, h0 + 0.42, CELL_W * 2 - 0.3, 0.95, 0.16, trim);
        out.add({ x: b.x + u * c + (d / 2 + 0.86) * s, z: b.z - u * s + (d / 2 + 0.86) * c, yaw, w: CELL_W * 2 - 0.3, d: 0.08 }, h0 + 0.58, 0.72, accent);
      }
    } else if (style === 1 && reach > 0.9 && cols >= 4) {
      // Cuerpo saliente con ventanas.
      const n = Math.max(2, cols - 2);
      const h0 = y + lo * CELL_H;
      const h1 = Math.min(top - 1.2, y + hi * CELL_H + 1.4);
      if (free1 < 0 && h1 - h0 > 5) {
        put((u0(1) + u0(n)) / 2, h0, n * CELL_W, 0.95, h1 - h0, light, KIND.wall, Math.floor(fr() * 900) / 10);
        put((u0(1) + u0(n)) / 2, h0 - 0.3, n * CELL_W + 0.3, 1.05, 0.3, trim);
        put((u0(1) + u0(n)) / 2, h1, n * CELL_W + 0.3, 1.05, 0.3, trim);
      }
    } else if (style === 2) {
      // Costillas verticales entre ventanas, una con tubo de neón.
      const neon = 1 + Math.floor(fr() * Math.max(1, cols - 1));
      const h0 = y + CELL_H + 0.2;
      for (let i = 1; i < cols; i++) {
        const u = -w / 2 + i * CELL_W;
        const parts = free1 < 0 ? [[h0, top - 0.8]] : [[h0, free0], [free1, top - 0.8]];
        for (const [a, z] of parts) if (z - a > 1.5) {
          put(u, a, 0.3, 0.38, z - a, trim);
          if (i === neon) put(u, a + 0.4, 0.12, 0.5, z - a - 0.8, accent, KIND.glow);
        }
      }
    } else {
      // Cornisas por piso.
      for (let j = lo + 1; j <= hi; j += 2) if (clear(y + j * CELL_H - 0.2, y + j * CELL_H + 0.3)) put(0, y + j * CELL_H - 0.12, w, 0.42, 0.26, light);
    }
    // Aires acondicionados bajo algunas ventanas y un caño de bajada.
    let units = 0;
    for (let j = lo; j < hi && units < 5; j++) for (let i = 0; i < cols && units < 5; i++) {
      if (fr() > 0.16 || style === 0 || style === 1) continue;
      const h0 = y + j * CELL_H + 0.05;
      if (!clear(h0, h0 + 0.9)) continue;
      units++;
      put(u0(i) + 0.5, h0, 1.05, 0.55, 0.72, METAL);
    }
    if (fr() < 0.6) put(-w / 2 + CELL_W * (1 + Math.floor(fr() * Math.max(1, cols - 1))) - 0.35, y, 0.18, 0.2, top - y - 0.8, METAL);
    // Toldos en la planta baja.
    if (lo === 1 && reach > 1.1) for (let i = 0; i < cols; i++) if (fr() < 0.45) {
      put(u0(i), y + 2.75, 2.5, 1.15, 0.14, accent);
      out.add({ x: b.x + u0(i) * c + (d / 2 + 1.08) * s, z: b.z - u0(i) * s + (d / 2 + 1.08) * c, yaw, w: 2.5, d: 0.07 }, y + 2.42, 0.36, accent);
    }
  };

  // ---- edificios ----
  const WALLS = [0x4b4270, 0x2f4a72, 0x6b3f6c, 0x3f3a68, 0x5e4c74, 0x2c5266, 0x7a4558].map(col);
  const ROOF = col(0x3a3458);
  const roofs: { b: Box; y: number; look: number }[] = []; // look: hacia dónde miran sus carteles
  const building = (b: Box, want: number, front: boolean, gap = 3.5, look = b.yaw): boolean => {
    if (taken.some((o) => boxesTouch(o, b))) return false;
    const top = Math.min(want, space.ceiling(b, gap), railCap(b));
    if (top < 6) return false;
    const y = seat(b);
    const out = block(b.x, b.z);
    const wall = pick(WALLS);
    out.add(b, y, top - y, wall, KIND.wall, Math.floor(r() * 900) / 10);
    taken.push(b);
    // Remate: pretil, casilla de escalera, aires.
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const local = (u: number, v: number): [number, number] => [b.x + u * c + v * s, b.z - u * s + v * c];
    const part = (u: number, v: number, w: number, d: number, h: number, color: THREE.Color): void => {
      const [x, z] = local(u, v);
      out.add({ x, z, yaw: b.yaw, w, d }, top, h, color);
    };
    if (top < 60 && space.road(b.x, b.z, 70).d < 60) { // lo lejano va sin detalle de techo
      for (const k of [1, -1]) {
        part(0, (k * (b.d - 0.4)) / 2, b.w, 0.4, 0.9, wall);
        part((k * (b.w - 0.4)) / 2, 0, 0.4, b.d - 0.8, 0.9, wall);
      }
      if (space.ceiling(b, 0) > top + 4) {
        part((r() - 0.5) * b.w * 0.4, (r() - 0.5) * b.d * 0.4, 3.4, 3, 2.8, ROOF);
        for (let k = 0; k < 3; k++) part((r() - 0.5) * (b.w - 3), (r() - 0.5) * (b.d - 3), 1.6, 1, 1.1, col(0x8a80b0));
      }
    }
    roofs.push({ b, y: top, look });
    // La cara que da a la calle: el frente, o en el relleno la más cercana.
    let q = 0;
    if (!front) {
      let best = Infinity;
      for (let k = 0; k < 4; k++) {
        const f = b.yaw + (k * Math.PI) / 2;
        const h = (k % 2 ? b.w : b.d) / 2 + 2;
        const at4 = space.road(b.x + Math.sin(f) * h, b.z + Math.cos(f) * h, 60).d;
        if (at4 < best) [best, q] = [at4, k];
      }
    }
    const rd = space.road(b.x, b.z, 55);
    if (rd.d < 42 && top > rd.y + 1) {
      const f = b.yaw + (q * Math.PI) / 2;
      const [fw, fd] = q % 2 ? [b.d, b.w] : [b.w, b.d];
      const ahead: Box = { x: b.x + Math.sin(f) * (fd / 2 + 0.7), z: b.z + Math.cos(f) * (fd / 2 + 0.7), yaw: f, w: fw, d: 1.2 };
      const room = !taken.some((o) => o !== b && boxesTouch(o, ahead)) && space.free(ahead, y, top, 0.2);
      relief(b, q, y, top, wall, room ? 1.3 : 0.5, rd.y, front || rd.d < 30);
    }
    // Carteles en el frente.
    if (!front) return true;
    const [fx, fz] = [s, c];
    const cy = (h: number, lo: number): number => y + Math.min(top - y - h / 2 - 1, lo + h / 2 + r() * Math.max(0, Math.min(14, top - y - lo - h - 2)));
    if (top - y > 11 && r() < 0.75) {
      // Vertical, perpendicular a la fachada.
      const k = freshSign('v', V_SIGNS, b.x, b.z);
      const h = Math.min(top - y - 5, 6 + r() * 5);
      const w = h / 4;
      const [x, z] = local((r() < 0.5 ? 1 : -1) * (b.w / 2 - 0.6), b.d / 2 + w / 2 + 0.15);
      const yy = cy(h, 4.6);
      signs.add(x, yy, z, b.yaw + Math.PI / 2, w, h, 0.4, uvV(k), true);
      signs.glow(x, yy, z, b.yaw + Math.PI / 2, w * 3.4, h * 1.5, SIGN_COLORS[k % 4]);
    }
    if (r() < 0.6 && !posters.near(b.x, b.z, 9)) {
      const k = freshSign('h', H_SIGNS, b.x, b.z);
      const w = Math.min(b.w * 0.75, 5 + r() * 4);
      const yy = cy(w / 2, 3.8);
      signs.add(b.x + fx * (b.d / 2 + 0.2), yy, b.z + fz * (b.d / 2 + 0.2), b.yaw, w, w / 2, 0.3, uvH(k));
      signs.glow(b.x + fx * (b.d / 2 + 0.5), yy, b.z + fz * (b.d / 2 + 0.5), b.yaw, w * 1.7, w * 1.3, SIGN_COLORS[(k + 1) % 4]);
    }
    return true;
  };
  // Alto según la carretera de al lado: junto a las azoteas, techos a la altura del kart; en la calle, un cañón de edificios.
  const heightNear = (roadY: number): number => (roadY > 10 ? roadY + (r() < 0.3 ? 5 + r() * 16 : -4 + r() * 4) : 13 + r() * 19);
  let next = 0;
  // Primera fila, paralela a la calle, a los dos lados de cada rama.
  // El pasillo primero: sus dos filas van pegadas a la calle.
  [...track.branches].sort((a, b) => Number(b.id === 'pasillo') - Number(a.id === 'pasillo')).forEach((br) => {
    for (const side of [1, -1]) {
      let house = false;
      let s = 4;
      while (s < br.length - 4) {
        const w = 10 + r() * 7;
        const d = 10 + r() * 5;
        const sm = br.samples[Math.min(br.samples.length - 1, Math.round(((s + w / 2) / br.length) * br.samples.length))];
        s += w + 1.2;
        const onMain = br === main;
        const inMarket = onMain && sm.s > MARKET[0] && sm.s < MARKET[1];
        const inCanal = onMain && sm.s > CANAL[0] - 8 && sm.s < CANAL[1] + 8;
        const gap = br.id === 'pasillo' ? 1.5 : inMarket ? 6.6 : inCanal ? 10.6 : 3.2 + r() * 1.5;
        const [x, z] = lateralPt(sm, side * (sm.w / 2 + EDGE + gap + d / 2));
        const yaw = yawTo(-side * sm.tz, side * sm.tx);
        if (sm.y < 6 && !house && !inCanal && br.id !== 'pasillo' && r() < 0.42) {
          const h = 15;
          const [px2, pz2] = lateralPt(sm, side * (sm.w / 2 + EDGE + gap + 5));
          const b: Box = { x: px2, z: pz2, yaw, w: 8, d: 10 };
          if (space.ceiling(b, 1.2) === Infinity && railCap(b) > h && !taken.some((o) => boxesTouch(o, b))) {
            house = true;
            houses[next++ % houses.length].add(px2, seat(b) + 0.35, pz2, yaw, h);
            taken.push(b);
            continue;
          }
        }
        house = false;
        building({ x, z, yaw, w, d }, heightNear(sm.y), true, Math.min(2.2, gap - 0.3), yawTo(-side * sm.tz - sm.tx, side * sm.tx - sm.tz));
      }
    }
  });
  // Relleno: manzanas hasta 130 m de la Pista, más altas cuanto más lejos.
  {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const sm of main.samples) {
      x0 = Math.min(x0, sm.x); x1 = Math.max(x1, sm.x);
      z0 = Math.min(z0, sm.z); z1 = Math.max(z1, sm.z);
    }
    const M = 130;
    for (let x = x0 - M; x < x1 + M; x += 21) for (let z = z0 - M; z < z1 + M; z += 21) {
      const b: Box = { x: x + (r() - 0.5) * 4, z: z + (r() - 0.5) * 4, yaw: 0, w: 14 + r() * 4, d: 14 + r() * 4 };
      const near = space.road(b.x, b.z, 90);
      const far = Math.min(near.d, 130);
      const inside = b.x > x0 && b.x < x1 && b.z > z0 && b.z < z1;
      building(b, inside ? Math.max(9, heightNear(near.y) + far * 0.05) : 18 + r() * 22 + far * 0.24, false);
    }
  }
  // Techos a la altura de la calle alta: tanques, antenas, ropa tendida, claraboyas y carteles sobre postes.
  const CLOTH = [0xff5a8a, 0xf3ecdf, 0x35c8d8, 0xffc23a, 0x8a6cf0].map(col);
  let roofTurn = 0;
  for (const { b, y, look } of roofs) {
    const rd = space.road(b.x, b.z, 60);
    if (rd.y < 9 || rd.d > 30 || y > rd.y + 2.5 || y < rd.y - 9 || Math.min(b.w, b.d) < 9) continue;
    if (space.ceiling(b, 0) < y + 12 || railCap(b) < y + 12) continue;
    const out = block(b.x, b.z);
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const at2 = (u: number, v: number): [number, number] => [b.x + u * c + v * s, b.z - u * s + v * c];
    const up = (u: number, v: number, h: number): THREE.Vector3 => {
      const [x, z] = at2(u, v);
      return new THREE.Vector3(x, y + h, z);
    };
    const hw = b.w / 2 - 1.6;
    const hd = b.d / 2 - 1.6;
    const kind = roofTurn++ % 4;
    if (kind === 0 || kind === 2) {
      const [x, z] = at2(-hw + 1.6, 0);
      layers.tanque.add(x, y, z, r() * 6.28, 6.5 + r() * 2);
    }
    if (kind === 1) {
      const [x, z] = at2(0, 0);
      const k = freshSign('h', H_SIGNS, x, z);
      for (const u of [-2.6, 2.6]) out.beam(up(u * Math.cos(look - b.yaw), -u * Math.sin(look - b.yaw), 0), up(u * Math.cos(look - b.yaw), -u * Math.sin(look - b.yaw), 3), 0.3, IRON);
      signs.add(x, y + 4.4, z, look, 8, 4, 0.35, uvH(k));
      signs.glow(x + Math.sin(look) * 0.4, y + 4.4, z + Math.cos(look) * 0.4, look, 13, 9, SIGN_COLORS[(k + 1) % 4]);
    }
    if (kind !== 1) {
      // Cuerda con ropa a lo largo del borde que da a la calle.
      const v = hd;
      out.beam(up(-hw, v, 0), up(-hw, v, 3.3), 0.14, IRON);
      out.beam(up(hw, v, 0), up(hw, v, 3.3), 0.14, IRON);
      out.beam(up(-hw, v, 3.1), up(hw, v, 3.1), 0.07, IRON);
      for (let u = -hw + 0.9; u < hw - 0.8; u += 1.5) {
        if (r() < 0.2) continue;
        const [x, z] = at2(u, v);
        const h = 1 + r() * 0.8;
        out.add({ x, z, yaw: b.yaw, w: 1.05, d: 0.08 }, y + 3.1 - h, h, pick(CLOTH));
      }
    }
    if (kind === 2 || kind === 3) {
      const [x, z] = at2(hw - 1.4, -hd + 1.4);
      out.add({ x, z, yaw: b.yaw, w: 3.2, d: 2.6 }, y, 0.7, IRON);
      out.add({ x, z, yaw: b.yaw, w: 2.8, d: 2.2 }, y + 0.7, 0.25, col(kind === 2 ? 0xffc46a : 0x35c8d8), KIND.glow);
    }
    const mast = up(hw - 0.3, kind === 1 ? -hd : 0, 0);
    const tip = mast.clone().setY(y + 6.5 + r() * 2);
    out.beam(mast, tip, 0.14, IRON);
    for (const k of [1.2, 1.9, 2.6]) out.beam(tip.clone().add(new THREE.Vector3(-0.4 * k, -k, 0)), tip.clone().add(new THREE.Vector3(0.4 * k, -k, 0)), 0.09, IRON);
    out.add({ x: tip.x, z: tip.z, yaw: 0, w: 0.35, d: 0.35 }, tip.y, 0.35, col(0xff3a4a), KIND.glow);
  }

  // ---- faroles de calle ----
  for (let s = 14, k = 0; s < main.length; s += 24, k++) {
    if (s > MARKET[0] && s < MARKET[1]) continue;
    const sm = at(s);
    const side = k % 2 ? 1 : -1;
    const edge = sm.w / 2 + EDGE;
    const [x, z] = lateralPt(sm, side * (edge + 0.4));
    const top = sm.y - side * edge * Math.tan(sm.bank);
    if (!space.free({ x, z, yaw: 0, w: 0.2, d: 0.2 }, top + 0.5, top + 8, 0.1)) continue;
    const out = block(x, z);
    const foot = sm.y > 3 ? top - 1 : terrain.heightAt(x, z) - 0.4;
    const yaw = yawTo(-side * sm.tz, side * sm.tx);
    out.add({ x, z, yaw, w: 0.26, d: 0.26 }, foot, top + 7 - foot, IRON);
    const [ax, az] = lateralPt(sm, side * (edge - 1));
    const c = s > CANAL[0] && s < CANAL[1] ? GREEN : sm.y > 10 ? NEON.pink : k % 4 < 2 ? NEON.cyan : 0xffc46a;
    out.add({ x: ax, z: az, yaw, w: 0.3, d: 3 }, top + 6.9, 0.2, IRON);
    out.add({ x: ax, z: az, yaw, w: 0.36, d: 2.4 }, top + 6.72, 0.18, col(c), KIND.glow);
    signs.glow(ax, top + 6.6, az, yawTo(sm.tx, sm.tz), 5, 5, c);
  }

  // ---- tren ----
  {
    const y = RAIL.y;
    for (let x = RAIL.x0; x < RAIL.x1; x += 60) block(x + 30, RAIL.z).add({ x: x + 30, z: RAIL.z, yaw: 0, w: 60, d: 4.6 }, y - 1.6, 1.6, CONCRETE);
    for (let x = RAIL.x0; x < RAIL.x1; x += 60) for (const k of [1, -1]) block(x + 30, RAIL.z).add({ x: x + 30, z: RAIL.z + k * 2.35, yaw: 0, w: 60, d: 0.1 }, y - 1.0, 0.45, col(NEON.cyan), KIND.glow);
    for (let x = RAIL.x0 + 15; x < RAIL.x1; x += 40) {
      const b: Box = { x, z: RAIL.z, yaw: 0, w: 2, d: 2 };
      const g0 = seat(b);
      if (space.free(b, g0, y, 0.6)) block(x, RAIL.z).add(b, g0, y - 1.6 - g0, CONCRETE);
    }
  }
  const train = new THREE.Group();
  {
    const cars = new Boxes();
    for (let k = 0; k < 5; k++) {
      const x = k * 17.4;
      cars.add({ x, z: 0, yaw: 0, w: 16.6, d: 3.4 }, 0.4, 3.6, col(0x8d86b4));
      cars.add({ x, z: 0, yaw: 0, w: 15.4, d: 3.5 }, 2, 1.1, col(0xffd98a), KIND.glow);
      cars.add({ x, z: 0, yaw: 0, w: 16.7, d: 3.52 }, 1.1, 0.35, col(NEON.pink), KIND.glow);
    }
    train.add(cars.mesh(facade, 'train'));
    train.position.set(RAIL.x0, RAIL.y, RAIL.z);
    group.add(train);
  }

  // ---- armado ----
  for (const b of blocks.values()) {
    const m = b.mesh(facade, 'city');
    m.receiveShadow = true;
    group.add(m);
  }
  const chunks: Chunk[] = [];
  for (const l of [...Object.values(layers), ...houses, ...food]) if (l.count) l.build(chunks, group);
  for (const [set, map, name] of [[signs, atlas, 'signs'], [posters, posterAtlas(), 'posters']] as const) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(set.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(set.uv, 2));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.5, 1.5, 1.5) })); // más de 1: resplandece
    m.name = name;
    g.computeVertexNormals();
    group.add(m);
  }
  if (!low) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(signs.halo.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(signs.halo.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(signs.halo.col, 3));
    const tex = canvasTex(64, (c, s) => {
      const gr = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, '#fff');
      gr.addColorStop(0.35, '#555');
      gr.addColorStop(1, '#000');
      c.fillStyle = gr;
      c.fillRect(0, 0, s, s);
    });
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
    m.name = 'halos';
    group.add(m);
  }
  {
    const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.55, 7, 5).scale(1, 0.85, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2.2) }), lanterns.length);
    const m = new THREE.Matrix4();
    lanterns.forEach((l, i) => {
      im.setMatrixAt(i, m.makeTranslation(l.p.x, l.p.y, l.p.z));
      im.setColorAt(i, col(l.c));
    });
    im.computeBoundingSphere();
    im.name = 'lanterns';
    group.add(im);
  }

  const vapor = steam.length ? createSmoke(steam, { rise: [1.6, 6.5, 0.5], dark: [0.42, 0.34, 0.62], light: [0.68, 0.6, 0.86], alpha: 0.5 }) : null;
  if (vapor) group.add(vapor.mesh);

  // ---- atmósfera ----
  const { scene, ambient, hemi, sun, rim, renderer } = rig;
  const moon = new THREE.Vector3(-0.55, 0.52, -0.65).normalize();
  const sky = createKuroSky(new THREE.Vector3(-0.55, 0.25, -0.65), new THREE.Color(HAZE));
  group.add(sky.mesh);
  const fog = new THREE.Fog(new THREE.Color(HAZE), 90, 720);
  scene.fog = fog;
  scene.background = new THREE.Color(HAZE);
  // Luna fría de costado, rebote rosa de los neones desde la calle y un contraluz magenta.
  ambient.color.set(0xb7a4ff);
  ambient.intensity = 0.45;
  hemi.color.set(0x8a90f0);
  hemi.groundColor.set(0xc04a9c);
  hemi.intensity = 1.5;
  sun.color.set(0xbcd0ff);
  sun.intensity = 3.4;
  rim.color.set(0xff4fa8);
  rim.intensity = 1.3;
  kartLight.rim.value.set(0.5, 0.42, 1.15);
  setupSunShadow(sun, renderer);
  scene.add(sun.target);

  let clock = 0;
  return {
    group,
    update(dt, fx, fy, fz): void {
      clock += dt;
      sky.update(clock, fx, fz);
      screenMat.uniforms.uTime.value = clock;
      water.uniforms.uTime.value = clock;
      vapor?.update(clock);
      aimSun(sun, moon, fx, fy, fz);
      rim.target.position.set(fx, fy, fz);
      rim.position.set(fx + 70, fy + 28, fz + 60);
      rim.target.updateMatrixWorld();
      train.position.x = RAIL.x0 - 90 + ((clock * 24) % (RAIL.x1 - RAIL.x0 + 180));
      train.visible = train.position.x > RAIL.x0 && train.position.x + 80 < RAIL.x1;
      for (const c of chunks) {
        const d = Math.hypot(c.cx - fx, c.cz - fz);
        for (const g of c.groups) g.obj.visible = d + c.r > g.lo && d - c.r < g.hi;
      }
    },
    dispose(): void {
      scene.fog = null;
      scene.remove(sun.target);
      sun.castShadow = false;
      renderer.shadowMap.enabled = false;
      ambient.color.set(0xffffff);
      ambient.intensity = 0.6;
      hemi.intensity = rim.intensity = 0;
      sun.color.set(0xffffff);
      sun.intensity = 1.2;
      sun.position.set(5, 10, 7);
      const shared = new Set<unknown>([...loaded, ...variants.values()].flatMap((p) => [p.geo, p.hullGeo, p.mat, p.hullMat])); // caché de piezas
      ads.dispose();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.geometry) return;
        if (!shared.has(m.geometry)) m.geometry.dispose();
        const mat = m.material as THREE.Material & { map?: THREE.Texture | null };
        if (shared.has(mat)) return;
        if (!loaded.some((p) => (p.mat as THREE.MeshToonMaterial).map === mat.map)) mat.map?.dispose();
        mat.dispose();
      });
    },
  };
}
