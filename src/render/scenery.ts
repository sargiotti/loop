import * as THREE from 'three';
import { quality } from './quality';
import { aimSun, setupSunShadow } from './sun-shadow';
import { kartLight } from './toon-light';
import { branchSampleAt, SHOULDER_W, WALL_MARGIN, WALL_T } from '../sim/track';
import { kartConfig } from '../sim/kartConfig';
import { cryptRoofY, GROUND_Y, getNaveTerrain, terrainCell } from './terrain';
import type { Branch, Track, TrackSample } from '../sim/track';
import naveData from '../tracks/nave-quemada.json';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyKartLook } from './kart-look';
import { loadModel } from './models';
import { simplify } from './simplify';
import { createSky } from './sky';
import { createSmoke } from './smoke';
import type { SmokeSource } from './smoke';
import type { Sky } from './sky';
import { loadBaked } from './baked-model';
import { createCryptVault, cryptLayout, VAULT_SPRING } from './crypt-vault';
import { createLiveScenery, LIVE_PIECES, loadLiveModels } from './live-scenery';

// Ambientación de Nave Quemada (B-02c): catedral en ruinas, fundición, campanas y cripta con velas.
// Los 10 modelos de public/models/nave se cargan una vez, con look toon + contorno, y se reparten con
// InstancedMesh por chunks (frustum culling por chunk + distancia de dibujo). Las posiciones salen de las
// muestras de la Pista y de `landmarks`; nada se coloca a menos de 3 m de la pared invisible.

interface Landmark { id: string; kind: string; x: number; z: number; h?: number; r?: number; w?: number; d?: number }
interface TunnelData { id: string; from: number; to: number }
const DATA = naveData as unknown as { landmarks: Landmark[]; tunnels: TunnelData[]; length: number };

export interface SceneryRig {
  scene: THREE.Scene;
  ambient: THREE.AmbientLight;
  hemi: THREE.HemisphereLight; // relleno: cielo arriba, rebote del suelo abajo
  sun: THREE.DirectionalLight; // la única que proyecta sombra
  rim: THREE.DirectionalLight; // contraluz
  renderer: THREE.WebGLRenderer;
}
export interface Scenery {
  group: THREE.Group;
  update(dt: number, fx: number, fy: number, fz: number, karts: readonly { x: number; z: number }[]): void;
  dispose(): void;
}

const SHOULDER = WALL_MARGIN;
const FLOOR_Y = -9.5; // suelo del foso y de la cripta (track-mesh)
const SAFE = 3; // m libres entre la pared invisible y cualquier pieza

const PAL = { ash: 0x2b2926, horizon: 0x8a6a2e, fog: 0x6e5530, amber: 0xffb15e, ember: 0xff8a2a, candle: 0xffc060 };
const DEFAULTS = { ambient: [0xffffff, 0.6] as const, sun: [0xffffff, 1.2] as const };

// Engranajes: s de la principal y lado (+ = izquierda).
const GEAR_SPOTS: [number, number][] = [[1322, 1], [1368, 1]];

// ---- utilidades -------------------------------------------------------------------------------------------

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d') as CanvasRenderingContext2D, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function radialTex(inner: string, outer: string): THREE.CanvasTexture {
  const t = canvasTex(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, inner);
    gr.addColorStop(1, outer);
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ---- piezas -----------------------------------------------------------------------------------------------

export interface Piece {
  name: string;
  geo: THREE.BufferGeometry;
  hullGeo: THREE.BufferGeometry;
  mat: THREE.Material;
  hullMat: THREE.Material;
  minY: number;
}
const pieces = new Map<string, Promise<Piece>>();

// Reemplazo de una pieza que no cargó: ocupa un cubo de 1 m, pero no dibuja nada.
function emptyPiece(name: string): Piece {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.setIndex([0, 0, 0]);
  geo.computeBoundingBox();
  const mat = new THREE.MeshBasicMaterial({ visible: false });
  return { name, geo, hullGeo: geo, mat, hullMat: mat, minY: -0.5 };
}

// `name`: pieza de Nave Quemada o, con carpeta, de otro Mundo (`kuro/templo`).
export function loadPiece(name: string): Promise<Piece> {
  let p = pieces.get(name);
  if (!p) {
    const file = name.includes('/') ? name : `nave/${name}`;
    p = loadModel(`${file}.glb`).then((g) => {
      applyKartLook(g);
      g.updateMatrixWorld(true);
      let mesh: THREE.Mesh | undefined;
      let hull: THREE.Mesh | undefined;
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (m.userData.isOutline) hull = m;
        else mesh = m;
      });
      if (!mesh || !hull) throw new Error(`${file}.glb sin malla`);
      const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const hullGeo = hull.geometry.clone().applyMatrix4(mesh.matrixWorld);
      geo.computeBoundingBox();
      // Las mallas de 3DAIStudio son cáscaras abiertas (láminas de una sola cara): de espaldas se veían huecos o, con
      // contorno, el negro del casco. Doble cara; la sombra sigue proyectándose con las caras traseras (sin acné).
      const mat = mesh.material as THREE.Material;
      mat.side = THREE.DoubleSide;
      mat.shadowSide = THREE.BackSide;
      return { name, geo, hullGeo, mat, hullMat: hull.material as THREE.Material, minY: geo.boundingBox?.min.y ?? 0 };
    }).catch((e) => {
      console.error(`No cargó ${file}.glb: la Pista sigue sin esa pieza`, e);
      pieces.delete(name); // la próxima carga vuelve a intentar
      return emptyPiece(name);
    });
    pieces.set(name, p);
  }
  return p;
}

// Distancias de dibujo (m): LOD1 = modelo simplificado sin contorno ni sombra; LOD2 = más simplificado, con la misma textura; `max` = fin del dibujo.
const LOD = quality.level === 'low' ? { l1: 90, l2: 180, max: 300, prop: 170 } : { l1: 120, l2: 300, max: 500, prop: 240 };
const FADE = 10; // m de fundido (dither) entre niveles: corto, porque las siluetas coinciden
const FADE_OUT = 18; // m de fundido al entrar / salir del dibujo

// Material con dither de distancia: la pieza se ve solo con `in` <= d <= `out` (fundido de FADE m), por ruido de pantalla
// estable. Los niveles contiguos usan el mismo ruido con umbrales complementarios: sin huecos ni solapes.
function lodMaterial<T extends THREE.Material>(base: T, inB: number, outB: number, farEnd = false): T {
  const m = base.clone() as T;
  const h = FADE / 2;
  // Rampas centradas en la frontera entre niveles (iguales a ambos lados: sin solape); el fin del dibujo se funde hacia adentro.
  const u = new THREE.Vector4(inB - h, inB + h, farEnd ? outB - FADE_OUT : outB - h, farEnd ? outB : outB + h);
  m.userData.lodCut = [inB, farEnd ? outB - FADE_OUT / 2 : outB]; // la tinta corta ahí en vez de fundir (ink-pass)
  const prev = base.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    prev.call(m, shader, r);
    shader.uniforms.uLod = { value: u };
    shader.vertexShader = 'varying float vLodD;\n' + shader.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\nvLodD = length(mvPosition.xyz);');
    shader.fragmentShader =
      'uniform vec4 uLod;\nvarying float vLodD;\n' +
      shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
{
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (!(n < smoothstep(uLod.x, uLod.y, vLodD) && n >= smoothstep(uLod.z, uLod.w, vLodD))) discard;
}`,
      );
  };
  const baseKey = base.customProgramCacheKey();
  m.customProgramCacheKey = () => `lod-dither|${baseKey}`;
  return m;
}

// Triángulos por nivel (0 = el modelo entero, de 1200 a 2500).
const LOD_TRIS = quality.level === 'low' ? [800, 360, 160] : [0, 700, 200];

interface LodSet { g0: THREE.BufferGeometry; g1: THREE.BufferGeometry; g2: THREE.BufferGeometry }
const lodSets = new Map<Piece, LodSet>();
function lodSet(p: Piece): LodSet {
  let s = lodSets.get(p);
  if (!s) {
    const [t0, t1, t2] = LOD_TRIS;
    const g0 = t0 ? simplify(p.geo, t0) : p.geo;
    const g1 = simplify(g0, t1);
    s = { g0, g1, g2: simplify(g1, t2) }; // cada nivel sale del anterior: comparten aristas y el cambio no salta
    lodSets.set(p, s);
  }
  return s;
}
export interface ChunkGroup { obj: THREE.Group; lo: number; hi: number }
export interface Chunk { groups: ChunkGroup[]; cx: number; cz: number; r: number }
const CELL = 40;

export interface LayerOpts { outline: boolean; lod?: boolean; l1?: number; l2?: number; reach?: number; maxD?: number; shadow?: boolean; loose?: number }

// Reparte una pieza en chunks espaciales. Hasta 4 repeticiones por chunk son Mesh sueltos; más, InstancedMesh.
// Sin `lod` ni `maxD` (landmarks): siempre visible, sin fundido. Con `lod`: 3 niveles. Con `maxD`: un nivel que se funde al irse.
export class Layer {
  private items: { cell: string; m: THREE.Matrix4; x: number; z: number }[] = [];
  private piece: Piece;
  private opts: LayerOpts;
  constructor(piece: Piece, opts: LayerOpts) {
    this.piece = piece;
    this.opts = { ...opts, shadow: opts.shadow !== false && !quality.ownShadowsOnly };
  }
  get count(): number {
    return this.items.length;
  }
  // `ground` = y del suelo donde apoya la base de la pieza; sx/sy/sz = tamaño en m por unidad del modelo.
  add(x: number, ground: number, z: number, yaw: number, sx: number, sy = sx, sz = sx): void {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, ground - this.piece.minY * sy, z),
      new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw),
      new THREE.Vector3(sx, sy, sz),
    );
    this.items.push({ cell: `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`, m, x, z });
  }
  build(out: Chunk[], parent: THREE.Group): void {
    const cells = new Map<string, typeof this.items>();
    for (const it of this.items) (cells.get(it.cell) ?? cells.set(it.cell, []).get(it.cell)!).push(it);
    const p = this.piece;
    const { lod, maxD } = this.opts;
    const far = maxD !== undefined ? maxD * (quality.level === 'low' ? 0.7 : 1) : lod ? LOD.max : Infinity;
    const l1 = this.opts.l1 ?? LOD.l1;
    const l2 = this.opts.l2 ?? LOD.l2;
    const levels: { geo: THREE.BufferGeometry; mat: THREE.Material; hull: boolean; lo: number; hi: number; shadow: boolean }[] = [];
    const h = FADE / 2;
    const NONE = -1000; // sin rampa de entrada
    if (lod) {
      const ls = lodSet(p);
      levels.push({ geo: ls.g0, mat: lodMaterial(p.mat, NONE, l1), hull: false, lo: 0, hi: l1 + h, shadow: this.opts.shadow !== false });
      if (this.opts.outline) levels.push({ geo: p.hullGeo, mat: lodMaterial(p.hullMat, NONE, l1), hull: true, lo: 0, hi: l1 + h, shadow: false });
      levels.push({ geo: ls.g1, mat: lodMaterial(p.mat, l1, l2), hull: false, lo: l1 - h, hi: l2 + h, shadow: false });
      levels.push({ geo: ls.g2, mat: lodMaterial(p.mat, l2, far, true), hull: false, lo: l2 - h, hi: far, shadow: false });
    } else if (far !== Infinity) {
      levels.push({ geo: p.geo, mat: lodMaterial(p.mat, NONE, far, true), hull: false, lo: 0, hi: far, shadow: this.opts.shadow !== false });
      if (this.opts.outline) levels.push({ geo: p.hullGeo, mat: lodMaterial(p.hullMat, NONE, far, true), hull: true, lo: 0, hi: far, shadow: false });
    } else {
      levels.push({ geo: p.geo, mat: p.mat, hull: false, lo: 0, hi: Infinity, shadow: this.opts.shadow !== false });
      if (this.opts.outline) levels.push({ geo: p.hullGeo, mat: p.hullMat, hull: true, lo: 0, hi: Infinity, shadow: false });
    }
    for (const list of cells.values()) {
      const groups: ChunkGroup[] = [];
      for (const [li, lv] of levels.entries()) {
        const name = `${p.name}:${li}`;
        let cg = groups.find((x) => x.lo === lv.lo && x.hi === lv.hi);
        if (!cg) groups.push((cg = { obj: new THREE.Group(), lo: lv.lo, hi: lv.hi }));
        const g = cg.obj;
        if (list.length <= (this.opts.loose ?? 4)) {
          for (const it of list) {
            const mesh = new THREE.Mesh(lv.geo, lv.mat);
            mesh.matrixAutoUpdate = false;
            mesh.matrix.copy(it.m);
            mesh.castShadow = lv.shadow;
            mesh.receiveShadow = !lv.hull;
            mesh.userData.isOutline = lv.hull;
            mesh.name = name;
            g.add(mesh);
          }
        } else {
          const im = new THREE.InstancedMesh(lv.geo, lv.mat, list.length);
          list.forEach((it, i) => im.setMatrixAt(i, it.m));
          im.instanceMatrix.needsUpdate = true;
          im.computeBoundingSphere();
          im.castShadow = lv.shadow;
          im.receiveShadow = !lv.hull;
          im.userData.isOutline = lv.hull;
          im.name = name;
          g.add(im);
        }
      }
      for (const cg of groups) parent.add(cg.obj);
      const cx = list.reduce((a, it) => a + it.x, 0) / list.length;
      const cz = list.reduce((a, it) => a + it.z, 0) / list.length;
      out.push({ groups, cx, cz, r: list.reduce((a, it) => Math.max(a, Math.hypot(it.x - cx, it.z - cz)), 0) + (this.opts.reach ?? 9) });
    }
  }
}

// Centro y radio de lo más alto de una pieza (su 4 % de arriba), en unidades del modelo.
function topOf(geo: THREE.BufferGeometry): { x: number; z: number; r: number } {
  const p = geo.getAttribute('position');
  const bb = geo.boundingBox as THREE.Box3;
  const cut = bb.max.y - 0.04 * (bb.max.y - bb.min.y);
  const b = new THREE.Box2();
  for (let i = 0; i < p.count; i++) if (p.getY(i) >= cut) b.expandByPoint(new THREE.Vector2(p.getX(i), p.getZ(i)));
  const c = b.getCenter(new THREE.Vector2());
  const size = b.getSize(new THREE.Vector2());
  return { x: c.x, z: c.y, r: (size.x + size.y) / 4 };
}

// ---- geometría de la Pista --------------------------------------------------------------------------------

export const lateralPt = (sm: TrackSample, lat: number): [number, number] => [sm.x + sm.tz * lat, sm.z - sm.tx * lat];

// Borde izquierdo y derecho de un tramo de muestras a `half` m del eje.
function corridor(br: Branch, i0: number, i1: number, half: (sm: TrackSample) => number, step = 3): { l: [number, number][]; r: [number, number][] } {
  const l: [number, number][] = [];
  const r: [number, number][] = [];
  const n = br.samples.length;
  for (let i = i0; ; i += step) {
    const k = Math.min(i, i1);
    const sm = br.samples[((k % n) + n) % n];
    l.push(lateralPt(sm, half(sm)));
    r.push(lateralPt(sm, -half(sm)));
    if (k >= i1) break;
  }
  return { l, r };
}

interface Grid { cells: Map<string, { sm: TrackSample; br: number }[]> }
function buildGrid(track: Track): Grid {
  const cells = new Map<string, { sm: TrackSample; br: number }[]>();
  track.branches.forEach((br, bi) => {
    for (const sm of br.samples) {
      const key = `${Math.floor(sm.x / 20)},${Math.floor(sm.z / 20)}`;
      (cells.get(key) ?? cells.set(key, []).get(key)!).push({ sm, br: bi });
    }
  });
  return { cells };
}

// Hay Pista (otra o la misma, lejos en s) demasiado cerca, o que pasa por encima / por la cripta.
function blocked(grid: Grid, x: number, ground: number, z: number, radius: number, height: number, own: number, ownS: number): boolean {
  if (Math.abs(ground - GROUND_Y) > 1.5) return true; // en la ladera del terreno que sigue a la Pista no se apoya nada
  const reach = radius + 10 + SHOULDER + 12;
  const c0x = Math.floor((x - reach) / 20);
  const c1x = Math.floor((x + reach) / 20);
  const c0z = Math.floor((z - reach) / 20);
  const c1z = Math.floor((z + reach) / 20);
  for (let cx = c0x; cx <= c1x; cx++) {
    for (let cz = c0z; cz <= c1z; cz++) {
      for (const { sm, br } of grid.cells.get(`${cx},${cz}`) ?? []) {
        if (br === own && Math.abs(sm.s - ownS) < 70) continue;
        const d = Math.hypot(sm.x - x, sm.z - z);
        if (sm.y < GROUND_Y + 0.7) {
          if (d < radius + sm.w / 2 + SHOULDER + 9) return true; // cripta / foso: el piso tiene un hueco
        } else if (sm.y < ground + height + 1) {
          if (d < radius + sm.w / 2 + SHOULDER + SAFE) return true;
        }
      }
    }
  }
  return false;
}

// Giro de la Pista alrededor de la muestra i: + = a la izquierda. Radio aproximado = 24 / |giro|.
function turn(br: Branch, i: number): number {
  const n = br.samples.length;
  const a = br.samples[(((i - 12) % n) + n) % n];
  const b = br.samples[(i + 12) % n];
  return -Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz);
}

// Radio (m) por debajo del cual, a velocidad de crucero, el kart no dobla sin soltar el acelerador o derrapar.
function tightRadius(): number {
  const c = kartConfig;
  const v = c.accel / c.drag;
  return v / (c.steerRate * (1 - (1 - c.steerAtMax) * (v / c.maxSpeed)));
}

// Curvas cerradas de una rama: tramos que giran más de 45° hacia un mismo lado y en alguna parte piden menos de
// `tightRadius`. `i0`..`i1`: muestras; `dir`: + = a la izquierda.
export function tightCurves(br: Branch): { i0: number; i1: number; dir: number }[] {
  const n = br.samples.length;
  const at = (i: number): TrackSample => br.samples[br.closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))];
  const ds = br.length / (br.closed ? n : n - 1);
  const limit = 1 / tightRadius();
  const k = br.samples.map((_, i) => {
    const a = at(i - 6);
    const b = at(i + 6);
    return -Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz) / (12 * ds);
  });
  const out: { i0: number; i1: number; dir: number }[] = [];
  for (let i = 0; i < n; i++) {
    const dir = Math.sign(k[i]);
    let j = i;
    let angle = 0;
    let max = 0;
    while (j < n && Math.abs(k[j]) >= 1 / 70 && Math.sign(k[j]) === dir) {
      angle += Math.abs(k[j]) * ds;
      max = Math.max(max, Math.abs(k[j]));
      j++;
    }
    if (j === i) continue;
    if (max > limit && angle > Math.PI / 4) out.push({ i0: i, i1: j - 1, dir });
    i = j - 1;
  }
  return out;
}

// Panel de curva: chapa oscura remachada con dos chevrones ámbar que apuntan a la derecha (para la izquierda se espeja).
function chevronTexture(): THREE.CanvasTexture {
  const t = canvasTex(256, (g, s) => {
    g.scale(1, 3 / 1.73); // el panel mide 3 x 1,73 m: se dibuja en sus proporciones
    const h = (s * 1.73) / 3;
    g.fillStyle = '#2a211b';
    g.fillRect(0, 0, s, h);
    g.strokeStyle = '#0d0906';
    g.lineWidth = 12;
    g.strokeRect(0, 0, s, h);
    g.fillStyle = '#7a6a58';
    for (const x of [18, s / 2, s - 18]) for (const y of [15, h - 15]) {
      g.beginPath();
      g.arc(x, y, 4.5, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#f0a22c';
    g.lineWidth = 7;
    g.lineJoin = 'miter';
    for (const x of [46, 130]) {
      g.beginPath();
      g.moveTo(x, 26); g.lineTo(x + 38, 26); g.lineTo(x + 86, h / 2); g.lineTo(x + 38, h - 26); g.lineTo(x, h - 26); g.lineTo(x + 46, h / 2);
      g.closePath();
      g.stroke();
      g.fill();
    }
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  return t;
}

// ---- cielo, suelo, partículas -----------------------------------------------------------------------------

function stoneTexture(): THREE.CanvasTexture {
  const rand = rng(7);
  const t = canvasTex(256, (g, s) => {
    g.fillStyle = '#4a4036';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) {
      const v = 40 + rand() * 50;
      g.fillStyle = `rgba(${v + 20},${v + 8},${v - 6},${0.25 + rand() * 0.35})`;
      const r = 3 + rand() * 14;
      g.beginPath();
      g.ellipse(rand() * s, rand() * s, r, r * (0.5 + rand() * 0.6), rand() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = 'rgba(15,11,8,0.55)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 18; i++) {
      g.beginPath();
      let x = rand() * s;
      let y = rand() * s;
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) g.lineTo((x += (rand() - 0.5) * 60), (y += (rand() - 0.5) * 60));
      g.stroke();
    }
    for (let i = 0; i < 200; i++) {
      g.fillStyle = `rgba(190,175,150,${0.08 + rand() * 0.12})`;
      g.fillRect(rand() * s, rand() * s, 2 + rand() * 3, 1 + rand() * 2);
    }
  });
  t.repeat.set(1 / 14, 1 / 14);
  t.anisotropy = 4;
  return t;
}

// Lava de la fundición: placas de costra oscura separadas por grietas de brasa, con alguna placa todavía fundida.
function lavaTexture(): THREE.CanvasTexture {
  const rand = rng(11);
  const t = canvasTex(256, (g, s) => {
    const N = 6; // celdas por lado; la vecindad se toma dando la vuelta, así la textura se repite sin costura
    const cell = s / N;
    const pts = Array.from({ length: N * N }, () => ({ x: 0.02 + rand() * 0.96, y: 0.02 + rand() * 0.96, hot: rand() < 0.14, tone: rand() }));
    const img = g.createImageData(s, s);
    for (let py = 0; py < s; py++) {
      for (let px = 0; px < s; px++) {
        // Borde quebrado: las grietas no salen rectas.
        const u = (px / s) * Math.PI * 2;
        const v = (py / s) * Math.PI * 2;
        const qx = (px + 9 * Math.sin(2 * u + 3 * v + 1) + 5 * Math.sin(5 * v - 3 * u) + 2 * Math.sin(11 * u + 9 * v)) / cell;
        const qy = (py + 9 * Math.sin(3 * u - 2 * v + 4) + 5 * Math.sin(4 * u + 5 * v) + 2 * Math.sin(8 * v - 13 * u)) / cell;
        let d1 = 9, d2 = 9, hit = pts[0];
        for (let y = Math.floor(qy) - 1; y <= Math.floor(qy) + 1; y++) {
          for (let x = Math.floor(qx) - 1; x <= Math.floor(qx) + 1; x++) {
            const p = pts[((((y % N) + N) % N) * N) + (((x % N) + N) % N)];
            const d = Math.hypot(x + p.x - qx, y + p.y - qy);
            if (d < d1) {
              d2 = d1;
              d1 = d;
              hit = p;
            } else if (d < d2) d2 = d;
          }
        }
        const gap = d2 - d1;
        let c: number[];
        if (gap < 0.045) c = [255, 208, 92]; // corazón de la grieta
        else if (gap < 0.12) c = [240, 112, 24];
        else if (hit.hot) c = d1 < 0.25 ? [236, 122, 30] : [186, 62, 14];
        else if (gap < 0.2) c = [120, 34, 10];
        else c = hit.tone < 0.5 ? [48, 24, 17] : [62, 32, 20];
        img.data.set([c[0], c[1], c[2], 255], (py * s + px) * 4);
      }
    }
    g.putImageData(img, 0, 0);
  });
  t.repeat.set(1 / 23, 1 / 23);
  t.anisotropy = 4;
  return t;
}

// Copo de ceniza: un polígono irregular y chico (entra en el círculo, para poder girarlo en el shader).
function flakeTexture(): THREE.CanvasTexture {
  const t = canvasTex(64, (g) => {
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(14, 24); g.lineTo(31, 9); g.lineTo(38, 21); g.lineTo(55, 27); g.lineTo(43, 36); g.lineTo(46, 52); g.lineTo(29, 43); g.lineTo(13, 46); g.lineTo(21, 34);
    g.closePath();
    g.fill();
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ---- escenario --------------------------------------------------------------------------------------------

// Niebla de altura: la profundidad de niebla crece cerca del suelo, así la lejanía se funde con el horizonte y las
// partes altas quedan más claras. Solo afecta a materiales con niebla (Nave Quemada es la única Pista que la usa).
let fogPatched = false;
export function patchHeightFog(): void {
  if (fogPatched) return;
  fogPatched = true;
  THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
	float fogWy = dot( viewMatrix[ 1 ].xyz, mvPosition.xyz ) + cameraPosition.y;
	vFogDepth = - mvPosition.z * ( 1.0 + 0.6 * exp( - max( fogWy + 1.0, 0.0 ) / 40.0 ) );
#endif`;
}

// `onPiece(k)`: parte de los modelos ya cargada, 0..1.
export async function createScenery(track: Track, rig: SceneryRig, onPiece?: (k: number) => void): Promise<Scenery> {
  patchHeightFog();
  const rand = rng(1337);
  const main = track.branches[0];
  const group = new THREE.Group();
  const chunks: Chunk[] = [];
  const grid = buildGrid(track);
  const sc = track.length / DATA.length;
  const jit = (v: number): number => v * (0.9 + rand() * 0.2);

  const names = ['rose_window', 'bell_tower', 'finish_gantry', 'forge_chimneys', 'iron_bridge', 'column', 'nave_wall', 'candles', 'ossuary_wall', 'bell'];
  let done = 0;
  const baked = ['crypt_boss', 'crypt_corbel', 'crypt_chandelier']; // piezas de la bóveda; si faltan, la bóveda usa las simples
  const total = names.length + baked.length + LIVE_PIECES.length;
  const step = (): void => onPiece?.(++done / total);
  const cryptLoad = Promise.all(baked.map((n) => loadBaked(`nave/${n}.glb`).finally(step)));
  const liveLoad = loadLiveModels(step);
  const loaded = await Promise.all(names.map((n) => loadPiece(n).finally(step)));
  const [boss, corbel, chandelier] = await cryptLoad;
  const live = createLiveScenery(await liveLoad);
  const P = Object.fromEntries(names.map((n, i) => [n, loaded[i]])) as Record<string, Piece>;
  const L = {
    rose: new Layer(P.rose_window, { outline: false }),
    tower: new Layer(P.bell_tower, { outline: false }),
    gantry: new Layer(P.finish_gantry, { outline: true }),
    chim: new Layer(P.forge_chimneys, { outline: false }),
    bridge: new Layer(P.iron_bridge, { outline: false, lod: true, l1: LOD.l1, reach: 14 }),
    column: new Layer(P.column, { outline: false, lod: true, l1: LOD.l1 }),
    wall: new Layer(P.nave_wall, { outline: false, lod: true, l1: LOD.l1 }),
    farWall: new Layer(P.nave_wall, { outline: false, lod: true, reach: 22, shadow: false }),
    farColumn: new Layer(P.column, { outline: false, lod: true, reach: 22, shadow: false }),
    candles: new Layer(P.candles, { outline: false, lod: true, l1: LOD.l1, l2: 200, maxD: LOD.prop }),
    ossuary: new Layer(P.ossuary_wall, { outline: false, lod: true, l1: LOD.l1, l2: 200, maxD: LOD.prop }),
    bell: new Layer(P.bell, { outline: true, lod: true, l1: LOD.l1, l2: 200, maxD: LOD.prop }),
  };
  const halos: number[] = []; // x, y, z de cada vela con halo
  const taken: { x: number; z: number; r: number }[] = []; // huellas de piezas al costado (la ambientación no las pisa)
  for (const h of track.hazards) for (const side of [13.2, -13.2]) taken.push({ x: h.x + h.tz * side, z: h.z - h.tx * side, r: 3 }); // torres de la campana (stunts.ts)

  const terrain = getNaveTerrain(track);
  const cell = terrainCell(quality.level === 'low');
  const gy = (x: number, z: number): number => terrain.heightAt(x, z);
  const seat = (x: number, z: number, r: number): number => terrain.seatAt(x, z, r, cell); // para apoyar piezas: en las laderas, el lado bajo del suelo dibujado
  const yawToward = (dx: number, dz: number): number => Math.atan2(dx, dz);
  const tunnel = DATA.tunnels[0];
  const iT0 = tunnel ? branchSampleAt(main, tunnel.from * sc) : -1;
  const iT1 = tunnel ? branchSampleAt(main, tunnel.to * sc) : -1;
  const inTunnel = (i: number, pad = 0): boolean => tunnel !== undefined && i >= iT0 - pad && i <= iT1 + pad;
  const sideSign = (i: number): number => (turn(main, i) > 0.16 ? 1 : turn(main, i) < -0.16 ? -1 : 0); // lado interior de la curva

  // Landmarks --------------------------------------------------------------------------------------------
  const facing = (x: number, z: number): number => yawToward(-x, -z); // el frente (+Z del modelo) mira al centro del circuito
  const nearestMain = (x: number, z: number): { i: number; d: number } => {
    let best = 0;
    let bd = Infinity;
    main.samples.forEach((sm, i) => {
      const d = Math.hypot(sm.x - x, sm.z - z);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return { i: best, d: bd };
  };
  // Aleja un punto de la Pista hasta respetar la banquina + SAFE (columnas y velas de los landmarks).
  const pushOut = (x: number, z: number, extra: number): [number, number] => {
    const { i, d } = nearestMain(x, z);
    const sm = main.samples[i];
    const need = sm.w / 2 + SHOULDER + SAFE + extra;
    if (d >= need) return [x, z];
    const k = need / Math.max(d, 0.01);
    return [sm.x + (x - sm.x) * k, sm.z + (z - sm.z) * k];
  };
  // El humo sale de la boca más alta del modelo (que lleva varias chimeneas).
  const mouth = topOf(P.forge_chimneys.geo);
  const smokers: SmokeSource[] = [];
  for (const lm of DATA.landmarks) {
    if (lm.kind === 'tower' || lm.kind === 'chimney') {
      const [x, z] = pushOut(lm.x, lm.z, 6);
      if (blocked(grid, x, gy(x, z), z, 6, 4, 0, -1000)) continue;
      taken.push({ x, z, r: (lm.h ?? 45) * 0.22 });
      if (lm.kind === 'tower') L.tower.add(x, seat(x, z, 4), z, facing(lm.x, lm.z) + 0.5, lm.h ?? 50);
      else {
        const yaw = lm.id.startsWith('coro') ? yawToward(-lm.x, -lm.z) : yawToward(0, 1);
        const h = lm.h ?? 40;
        const y = seat(x, z, 4);
        L.chim.add(x, y, z, yaw, h);
        const { x: mx, z: mz, r } = mouth;
        smokers.push({ x: x + (mx * Math.cos(yaw) + mz * Math.sin(yaw)) * h, y: y + h * 0.985, z: z + (mz * Math.cos(yaw) - mx * Math.sin(yaw)) * h, r: r * h });
      }
    }
    else if (lm.kind === 'column' || lm.kind === 'candles') {
      const idx = nearestMain(lm.x, lm.z).i;
      if (!inTunnel(idx, 6)) continue; // las del túnel las pone la sección de la cripta, sobre su piso
    }
  }

  // Pórtico (largada y ritmo de las rectas): la cara interior de sus torres está a 0,263 del ancho del modelo; el ancho
  // deja las torres fuera del muro (chequeo de gálibo) y el alto acompaña casi parejo (85 %), para que el arco no se vea
  // achatado. El zócalo de las torres (su 10 % de abajo, que se abre hacia adentro) queda enterrado bajo el nivel de la
  // calzada; las campanas (desde el 28 % del alto) quedan a unos 6 m.
  const addGantry = (sm: TrackSample): void => {
    const sx = (sm.w / 2 + SHOULDER_W + WALL_T + 0.4) / 0.263;
    const sy = sx * 0.85;
    const [lx, lz] = lateralPt(sm, sx * 0.39);
    const [rx, rz] = lateralPt(sm, -sx * 0.39);
    taken.push({ x: lx, z: lz, r: sx * 0.13 }, { x: rx, z: rz, r: sx * 0.13 });
    L.gantry.add(sm.x, Math.min(gy(lx, lz), gy(rx, rz), sm.y - 0.1 * sy - 0.2), sm.z, yawToward(-sm.tx, -sm.tz), sx, sy, sy);
  };
  // Pórtico de largada y meta, sobre la línea (frente hacia los karts que llegan).
  {
    // Meta (B-04a): su propia pieza, con START y FINISH en las dos caras; el pórtico común queda de reemplazo.
    const s0 = main.samples[0];
    if (live.has('finish_gate')) {
      live.add('finish_gate', s0.x, s0.y, s0.z, yawToward(-s0.tx, -s0.tz));
      for (const side of [1, -1]) {
        const [x, z] = lateralPt(s0, side * 14.3);
        taken.push({ x, z, r: 4 });
      }
    } else addGantry(s0);
  }

  // Rosetón junto a la salida del foso (ruta B).
  const roseBr = track.branches.find((b) => b.id === 'roseton');
  let pitPoly: { l: [number, number][]; r: [number, number][] } | null = null;
  if (roseBr && roseBr.holes[0]) {
    const [h0, h1] = roseBr.holes[0];
    const i0 = branchSampleAt(roseBr, h0);
    const i1 = branchSampleAt(roseBr, h1);
    pitPoly = corridor(roseBr, i0, i1, (sm) => sm.w / 2 + SHOULDER + 5, 2);
    // Portal del salto: el rosetón (un muro con una puerta chica abajo) va montado sobre una viga entre dos pilares,
    // atravesado sobre el aterrizaje, 5 m pasado el foso; el kart pasa por debajo todavía en el aire (llega a ~3,3 m sobre
    // la calzada). La cara de abajo de la viga queda a ROSE_CLEAR sobre el punto más alto de calzada + banquina, y los
    // pilares, fuera del muro. La ruta principal queda a más de 15 m del pilar de su lado.
    const ROSE_CLEAR = 7;
    const iw = branchSampleAt(roseBr, h1 + 5);
    const sm = roseBr.samples[iw];
    const reach = sm.w / 2 + SHOULDER_W;
    const top = Math.max(...[-reach, reach].map((l) => sm.y - l * Math.tan(sm.bank))) + Math.abs(sm.slope) * 3;
    const yBot = top + ROSE_CLEAR;
    const pLat = sm.w / 2 + SHOULDER + 2.2; // centro de cada pilar (de 3 m): su cara interior, 0,7 m fuera del muro
    const BEAM_H = 2.6;
    const yaw = yawToward(-sm.tx, -sm.tz); // frente (+Z) hacia los karts que llegan
    const parts: THREE.BufferGeometry[] = [];
    const box = (w: number, h: number, d: number, lat: number, y: number): void => {
      parts.push(new THREE.BoxGeometry(w, h, d).translate(lat, y, 0));
    };
    for (const side of [1, -1]) {
      const [px, pz] = lateralPt(sm, side * pLat);
      const y0 = gy(px, pz) - 0.5;
      const lat = -side * pLat; // en el marco local (X del modelo = lateral hacia la derecha del kart)
      box(3, yBot - y0, 3, lat, (y0 + yBot) / 2);
      box(4.2, 1.6, 4.2, lat, y0 + 1.3); // zócalo
      box(4, 1.1, 4, lat, yBot - 0.55); // capitel
    }
    box(2 * pLat + 5, BEAM_H, 4.6, 0, yBot + BEAM_H / 2); // viga
    box(2 * pLat + 6.2, 0.8, 5.4, 0, yBot + BEAM_H + 0.4); // cornisa
    const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()));
    parts.forEach((g) => g.dispose());
    const frame = new THREE.Mesh(merged, new THREE.MeshToonMaterial({ color: 0x4f4238 }));
    frame.position.set(sm.x, 0, sm.z);
    frame.rotation.y = yaw;
    frame.castShadow = true;
    frame.receiveShadow = true;
    frame.name = 'rose-portal';
    group.add(frame);
    const rs = (2 * pLat + 4) / 0.792; // el rosetón cubre la viga de punta a punta, parejo (escala uniforme)
    L.rose.add(sm.x, yBot + BEAM_H + 0.8, sm.z, yaw, rs, rs, rs * 0.5);
  }

  // Engranajes de la fundición (B-04c), de cara a la Pista: dos que engranan y uno más grande detrás. Van antes que los
  // muros, que les dejan lugar.
  const gears0 = taken.length;
  for (const [s, side] of GEAR_SPOTS) {
    if (!live.has('forge_gear')) break;
    const sm = main.samples[branchSampleAt(main, s * sc)];
    const pair = 2 * 4.55 * 1.1; // entre ejes: los dientes de uno entran en los huecos del otro
    for (const [along, back, size, spin] of [[-pair / 2, 0, 1.1, 0.5], [pair / 2, 0, 1.1, -0.5], [1, 5.5, 1.75, 0.28]]) {
      const [x0, z0] = lateralPt(sm, side * (sm.w / 2 + SHOULDER + SAFE + 5 + back));
      const [x, z] = [x0 + sm.tx * along, z0 + sm.tz * along];
      if (blocked(grid, x, gy(x, z), z, 5.5 * size, 12, 0, sm.s)) continue;
      live.add('forge_gear', x, seat(x, z, 3), z, yawToward(-side * sm.tz, side * sm.tx), size, [spin, spin < 0 ? Math.PI / 14 : 0]);
      taken.push({ x, z, r: 4.6 * size });
    }
  }

  // Muros de la nave y columnas de borde a los costados de los tramos bajos -----------------------------
  const gearsAt = taken.slice(gears0);
  const WALL_STEP = 14.5;
  const EDGE = (sm: TrackSample): number => sm.w / 2 + SHOULDER + SAFE;
  for (let s = 0; s < main.length; s += WALL_STEP) {
    const i = branchSampleAt(main, s);
    const sm = main.samples[i];
    if (inTunnel(i, 30)) continue;
    const high = sm.y > 4; // tramo elevado: el fondo de la nave queda más lejos y sube con la Pista
    if (high && Math.floor(s / WALL_STEP) % 2 === 1) continue;
    const inner = sideSign(i);
    for (const side of [1, -1]) {
      if (side === inner) continue;
      const size = jit(high ? sm.y + 14 : 14);
      const thick = 0.42 * size;
      const lat = EDGE(sm) + 3.2 + thick / 2 + (high ? 10 : 0);
      const [x, z] = lateralPt(sm, side * lat);
      if (blocked(grid, x, gy(x, z), z, 7.5, size, 0, sm.s)) continue;
      if (gearsAt.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + 6)) continue;
      L.wall.add(x, seat(x, z, size * 0.4), z, yawToward(sm.x - x, sm.z - z) + (rand() - 0.5) * 0.05, size);
      // Columna delante del muro, sobre el borde de la nave.
      if (!high && Math.floor(s / WALL_STEP) % 3 === 0) {
        const csz = jit(9);
        const [cx, cz] = lateralPt(sm, side * (EDGE(sm) + 1.6));
        if (!blocked(grid, cx, gy(cx, cz), cz, 2.2, csz, 0, sm.s)) {
          L.column.add(cx, seat(cx, cz, 1.6), cz, yawToward(sm.x - cx, sm.z - cz), csz);
          taken.push({ x: cx, z: cz, r: 2.2 });
        }
      }
    }
  }

  // Ruinas lejanas: dan horizonte a los tramos elevados y a las rectas abiertas.
  for (let s = 20; s < main.length; s += 100) {
    const i = branchSampleAt(main, s);
    const sm = main.samples[i];
    if (inTunnel(i, 60)) continue;
    const side = rand() < 0.5 ? 1 : -1;
    if (side === sideSign(i)) continue;
    const lat = EDGE(sm) + 40 + rand() * 90;
    const [x, z] = lateralPt(sm, side * lat);
    const wall = rand() < 0.65;
    const size = wall ? 24 + rand() * 14 : 20 + rand() * 10;
    if (blocked(grid, x, gy(x, z), z, size * 0.5, size, 0, sm.s)) continue;
    (wall ? L.farWall : L.farColumn).add(x, seat(x, z, size * 0.3), z, yawToward(sm.x - x, sm.z - z) + (rand() - 0.5) * 0.6, size);
  }

  // Puentes de hierro bajo los tramos elevados -----------------------------------------------------------
  track.branches.forEach((br, bi) => {
    for (let s = 8; s < br.length; s += 16) {
      const i = branchSampleAt(br, s);
      const sm = br.samples[i];
      if (sm.y < 3 || br.holes.some(([a, b]) => s > a - 16 && s < b + 4)) continue;
      const g0 = gy(sm.x, sm.z);
      if (blocked(grid, sm.x, g0, sm.z, 6, sm.y, bi, sm.s)) continue;
      // Bajo el punto más bajo de la losa sobre el puente (16 m de largo, con pendiente y peralte).
      const top = sm.y - 8 * Math.abs(sm.slope) - Math.min(8, sm.w * 0.5) / 2 * Math.abs(Math.tan(sm.bank)) - 1.05;
      const sy = Math.min(28, Math.max(10, (top - g0) / 0.62));
      L.bridge.add(sm.x, top - 0.62 * sy, sm.z, Math.atan2(-sm.tz, sm.tx), 16, sy, Math.min(8, sm.w * 0.5));
    }
  });

  // Incensario (B-04c) en la punta libre de una viga, se hamaca hacia la Pista y de vuelta sin llegar a la banquina.
  const hangCenser = (sm: TrackSample, x: number, y: number, z: number, side: number): void => {
    live.add('censer', x + sm.tx * 6.2, y, z + sm.tz * 6.2, yawToward(side * sm.tz, -side * sm.tx), 1.15);
  };
  // Campanas colgando de vigas, a los lados del rosetón ---------------------------------------------------
  const roseIdx = roseBr ? track.branches.indexOf(roseBr) : -1;
  const beams: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
  if (roseBr) {
    for (const d of [18, 34, 50]) {
      const sm = roseBr.samples[branchSampleAt(roseBr, d)];
      for (const side of [1, -1]) {
        const lat = sm.w / 2 + SHOULDER + SAFE + 1.2;
        const [px, pz] = lateralPt(sm, side * lat);
        const [bx, bz] = [px + sm.tx * 8, pz + sm.tz * 8];
        const pg = gy(px, pz);
        // Nada sobre la calzada ni la banquina de ninguna rama (la principal corre pegada a la ruta en sus primeros metros).
        if (blocked(grid, px, pg, pz, 1.2, 13, roseIdx, sm.s) || blocked(grid, bx, gy(bx, bz), bz, 1.2, 13, roseIdx, sm.s)) continue;
        const topY = sm.y + 13;
        beams.push({ x: px, y: (topY + pg) / 2, z: pz, sx: 1.1, sy: topY - pg, sz: 1.1 });
        // Viga de lado a lado del poste hacia el vecino a lo largo de la Pista.
        beams.push({ x: bx, y: topY, z: bz, sx: Math.abs(sm.tx) * 17 + Math.abs(sm.tz), sy: 1, sz: Math.abs(sm.tz) * 17 + Math.abs(sm.tx) });
        L.bell.add(bx, topY - 3.6, bz, rand() * 6.28, jit(2.8));
        hangCenser(sm, bx, topY - 0.4, bz, side);
      }
    }
  }

  // Galería: columnas y velas sobre los muros de la cubierta (la ruta corre a 12-21 m de altura).
  const galBr = track.branches.find((b) => b.id === 'galeria');
  if (galBr) {
    for (let d = 6; d < galBr.length - 6; d += 12) {
      const sm = galBr.samples[branchSampleAt(galBr, d)];
      for (const side of [1, -1]) {
        // Sobre el muro (de w/2 + banquina a + WALL_T): columnas finas y velas chicas, sin pisar la banquina.
        const lat = sm.w / 2 + SHOULDER_W + WALL_T / 2;
        const [x, z] = lateralPt(sm, side * lat);
        const yy = sm.y - side * lat * Math.tan(sm.bank) + 0.7;
        const [cx, cz] = lateralPt(sm, side * (lat + 0.05));
        if (d > 30 && d < galBr.length - 30) {
          if (Math.floor(d / 12) % 2 === 0) L.column.add(cx, yy, cz, rand() * 6.28, 0.9, jit(4.2), 0.9);
          else {
            L.candles.add(x, yy, z, rand() * 6.28, 0.55);
            halos.push(x, yy + 0.5, z);
          }
        }
      }
    }
  }

  // Ritmo en las rectas de largada y de ataque: pórticos, campanas colgando, chimeneas cerca.
  const rhythm = (sFrom: number, sTo: number): void => {
    for (let s = sFrom; s < sTo; s += 55) {
      // Los más cercanos a la meta no van: la tapaban y se le parecían.
      if (live.has('finish_gate') && (s < 60 || s > main.length - 140)) continue;
      const sm = main.samples[branchSampleAt(main, s)];
      addGantry(sm);
    }
    for (let s = sFrom + 28; s < sTo; s += 55) {
      const sm = main.samples[branchSampleAt(main, s)];
      for (const side of [1, -1]) {
        const [px, pz] = lateralPt(sm, side * (sm.w / 2 + SHOULDER + SAFE + 1.2));
        const [bx, bz] = [px + sm.tx * 8, pz + sm.tz * 8];
        if (blocked(grid, px, gy(px, pz), pz, 1.2, 13, 0, sm.s) || blocked(grid, bx, gy(bx, bz), bz, 1.2, 13, 0, sm.s)) continue;
        const pg = gy(px, pz);
        const topY = 12;
        beams.push({ x: px, y: (topY + pg) / 2, z: pz, sx: 1.1, sy: topY - pg, sz: 1.1 });
        beams.push({ x: bx, y: topY, z: bz, sx: Math.abs(sm.tx) * 17 + Math.abs(sm.tz), sy: 1, sz: Math.abs(sm.tz) * 17 + Math.abs(sm.tx) });
        L.bell.add(bx, topY - 3.6, bz, rand() * 6.28, jit(2.8));
        hangCenser(sm, bx, topY - 0.4, bz, side);
      }
    }
    for (const sMid of [sFrom + 45, sTo - 45]) {
      const sm = main.samples[branchSampleAt(main, sMid)];
      const side = sMid === sFrom + 45 ? 1 : -1;
      const [x, z] = lateralPt(sm, side * (sm.w / 2 + SHOULDER + SAFE + 16));
      if (!blocked(grid, x, gy(x, z), z, 6, 30, 0, sm.s)) L.chim.add(x, gy(x, z), z, yawToward(sm.x - x, sm.z - z), 30 + rand() * 8);
    }
  };
  rhythm(20, 160);
  rhythm(1790, 1950);

  // Carteles de bifurcación (60 m antes de cada una): tablero con flecha naranja hacia la ruta B.
  const arrowTex = canvasTex(128, (g, sz) => {
    g.fillStyle = '#1c1612';
    g.fillRect(0, 0, sz, sz);
    g.strokeStyle = '#e08a2a';
    g.lineWidth = 10;
    g.strokeRect(6, 6, sz - 12, sz - 12);
    g.fillStyle = '#e08a2a';
    g.beginPath();
    g.moveTo(24, 52); g.lineTo(70, 52); g.lineTo(70, 30); g.lineTo(108, 64); g.lineTo(70, 98); g.lineTo(70, 76); g.lineTo(24, 76);
    g.closePath();
    g.fill();
  });
  arrowTex.wrapS = arrowTex.wrapT = THREE.ClampToEdgeWrapping;
  const signs = new THREE.Group();
  const signMat = new THREE.MeshBasicMaterial({ map: arrowTex });
  const postMat = new THREE.MeshToonMaterial({ color: 0x2c2825 });
  for (const br of track.branches.slice(1)) {
    const sm = main.samples[branchSampleAt(main, br.from - 60)];
    const side = -1; // las rutas B salen a la derecha
    const [x, z] = lateralPt(sm, side * (sm.w / 2 + SHOULDER_W + WALL_T + 1.4));
    const yy = sm.y - side * (sm.w / 2 + SHOULDER_W + WALL_T + 1.4) * Math.tan(sm.bank);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4, 0.3), postMat);
    post.position.set(x, yy + 2, z);
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 0.2), [postMat, postMat, postMat, postMat, signMat, postMat]);
    board.position.set(x, yy + 4.6, z);
    board.rotation.y = yawToward(-sm.tx, -sm.tz);
    signs.add(post, board);
  }
  group.add(signs);

  // Flechas de curva (B-05): paneles detrás del muro de afuera de cada curva cerrada, de cara al que llega. Se distinguen
  // de los carteles de bifurcación por la forma (apaisados, bajos, dos chevrones). Tres dibujos: paneles a cada mano y
  // sus patas.
  {
    const PW = 3;
    const PH = 1.73;
    const chevMat = new THREE.MeshBasicMaterial({ map: chevronTexture() });
    // Todo lo que no es la cara usa un texel liso de la chapa.
    const flat = (uv: THREE.BufferAttribute, from: number, to: number): void => {
      for (let v = from; v < to; v++) uv.setXY(v, 0.06, 0.5);
    };
    const panelGeo = (mirror: boolean): THREE.BoxGeometry => {
      const g = new THREE.BoxGeometry(PW, PH, 0.16);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      flat(uv, 0, 16); // costados, arriba y abajo
      flat(uv, 20, 24); // dorso
      if (mirror) for (let v = 16; v < 20; v++) uv.setX(v, 1 - uv.getX(v));
      return g;
    };
    const legGeo = new THREE.BoxGeometry(0.16, 1, 0.16).translate(0, -0.5, 0); // cuelga del origen
    flat(legGeo.getAttribute('uv') as THREE.BufferAttribute, 0, 24);
    const right: THREE.Matrix4[] = [];
    const left: THREE.Matrix4[] = [];
    const legs: THREE.Matrix4[] = [];
    const one = new THREE.Vector3(1, 1, 1);
    const down = new THREE.Vector3(0, -1, 0);
    track.branches.forEach((br, bi) => {
      for (const { i0, i1, dir } of tightCurves(br)) {
        const ds = br.length / (br.closed ? br.samples.length : br.samples.length - 1);
        const len = (i1 - i0) * ds;
        const count = THREE.MathUtils.clamp(Math.round(len / 18), 3, 5);
        const side = -dir;
        for (let c = 0; c < count; c++) {
          // Desde un poco antes de la curva hasta sus tres cuartos.
          const i = Math.round(i0 - 4 / ds + ((0.75 * len + 4) / ds) * (c / (count - 1)));
          if (i < 0 || i >= br.samples.length || (bi === 0 && inTunnel(i, 10))) continue;
          const sm = br.samples[i];
          const edge = sm.w / 2 + SHOULDER_W + WALL_T;
          const lat = side * (edge + 1.7);
          const [x, z] = lateralPt(sm, lat);
          if (blocked(grid, x, GROUND_Y, z, 1.7, 400, bi, sm.s)) continue; // hay otra calzada ahí
          const top = sm.y - side * edge * Math.tan(sm.bank);
          const bottom = top + 1.35;
          // Normal de la cara: contra la marcha y un poco hacia la Pista.
          const nx = -sm.tx - side * sm.tz * 0.6;
          const nz = -sm.tz + side * sm.tx * 0.6;
          const q = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yawToward(nx, nz));
          (dir > 0 ? left : right).push(new THREE.Matrix4().compose(new THREE.Vector3(x, bottom + PH / 2, z), q, one));
          // Patas hasta el suelo; en los tramos elevados, cortas y con una ménsula contra el canto de la losa.
          const high = sm.y > 5;
          const foot = high ? top - 0.6 : Math.min(gy(x, z), top) - 0.3;
          const across = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
          for (const k of [-0.85, 0.85]) {
            const p = new THREE.Vector3(x + across.x * k, bottom + 0.1, z + across.z * k);
            legs.push(new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, bottom + 0.1 - Math.max(foot, top - 4.5), 1)));
            if (!high) continue;
            const inward = new THREE.Vector3(-side * sm.tz, 0, side * sm.tx);
            const off = (p.x - sm.x) * -inward.x + (p.z - sm.z) * -inward.z - edge; // cuánto sobresale del muro
            legs.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, foot + 0.08, p.z), new THREE.Quaternion().setFromUnitVectors(down, inward), new THREE.Vector3(1, off + 0.1, 1)));
          }
          taken.push({ x, z, r: 1.8 });
        }
      }
    });
    const add = (name: string, geo: THREE.BufferGeometry, list: THREE.Matrix4[]): void => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, chevMat, list.length);
      list.forEach((m, k) => im.setMatrixAt(k, m));
      im.computeBoundingSphere();
      im.name = name;
      group.add(im);
    };
    add('chevrons-right', panelGeo(false), right);
    add('chevrons-left', panelGeo(true), left);
    add('chevrons-legs', legGeo, legs);
  }

  // Cripta: columnas, osarios y velas dentro del túnel, apoyados en su piso (o en la trinchera, junto a los portales).
  const roofY = GROUND_Y;
  const floorY = (x: number, z: number): number => Math.max(FLOOR_Y, terrain.groundAt(x, z));
  if (tunnel) {
    for (let s = tunnel.from * sc - 8; s < tunnel.to * sc + 8; s += 16) {
      const i = branchSampleAt(main, s);
      const sm = main.samples[i];
      for (const side of [1, -1]) {
        const lat = sm.w / 2 + SHOULDER + SAFE + 1.2;
        const [x, z] = lateralPt(sm, side * lat);
        const fy = floorY(x, z);
        // Las de adentro terminan donde arrancan los nervios de la bóveda.
        const inside = s > tunnel.from * sc && s < tunnel.to * sc;
        const csz = (inside ? VAULT_SPRING - 0.45 : roofY - 0.4) - fy;
        const full = (roofY - FLOOR_Y - 0.4) * 0.98; // ancho de una columna entera; las de junto a los portales son más bajas
        const wide = inside ? full * 0.8 : full;
        if (csz > 2) L.column.add(x, fy, z, yawToward(sm.x - x, sm.z - z), wide, inside ? csz : csz * 0.98 * 0.95, wide);
        const [vx, vz] = lateralPt(sm, side * (lat - 2.2));
        const vy = floorY(vx, vz);
        L.candles.add(vx, vy, vz, rand() * 6.28, jit(1.3));
        halos.push(vx, vy + 0.9, vz);
      }
    }
    const OSS_H = 6.6;
    const OSS_MIN = 2.4;
    for (let s = tunnel.from * sc + 3; s < tunnel.to * sc - 3; s += 4.6) { // con su medio ancho, sin cruzar la fachada
      const i = branchSampleAt(main, s);
      const sm = main.samples[i];
      for (const side of [1, -1]) {
        const lat = sm.w / 2 + SHOULDER + 8 - 0.6;
        const [x, z] = lateralPt(sm, side * lat);
        // Junto a los portales el piso sube: el osario se entierra hasta quedar bajo el techo. Si quedarían a la vista menos
        // de OSS_MIN, no va: ahí la pared es la ladera de la trinchera, que llega al techo.
        const base = Math.max(FLOOR_Y, seat(x, z, 2.4));
        const top = Math.min(...[-3, 0, 3].flatMap((d) => [lat - 0.7, lat + 0.7].map((l) => cryptRoofY(main.samples[i + d], side * l)))) - 0.25;
        if (top - base < OSS_MIN) continue;
        L.ossuary.add(x, Math.min(base, top - OSS_H), z, yawToward(sm.x - x, sm.z - z), OSS_H);
      }
    }
  }
  if (tunnel) {
    const vault = createCryptVault(track, cryptLayout(track), { boss, corbel, chandelier });
    group.add(vault.group);
    chunks.push({ groups: [{ obj: vault.group, lo: 0, hi: 160 }], cx: vault.center.x, cz: vault.center.z, r: vault.radius });
    for (const l of vault.lights) halos.push(l.x, l.y, l.z);
  }
  // Jambas de piedra en los portales de la cripta (el dintel y la fachada son parte del terreno, que respeta el gálibo).
  if (tunnel && !live.has('crypt_facade')) {
    const frameMat = new THREE.MeshToonMaterial({ color: 0x5a4c40 });
    for (const iP of [iT0, iT1]) {
      const sm = main.samples[iP];
      const half = sm.w / 2 + SHOULDER_W + WALL_T;
      const yaw = yawToward(sm.tx, sm.tz);
      for (const side of [1, -1]) {
        const lat = side * (half + 0.8);
        const [jx, jz] = lateralPt(sm, lat);
        const y0 = sm.y - lat * Math.tan(sm.bank) - 1;
        const y1 = cryptRoofY(sm, lat) + 0.3;
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(1.6, y1 - y0, 2), frameMat);
        jamb.position.set(jx, (y0 + y1) / 2, jz);
        jamb.rotation.y = yaw;
        jamb.name = 'portal-jamb';
        group.add(jamb);
      }
    }
  }
  // Velas en la zona de ceniza (procesión) y en la salida de la cripta.
  for (const zs of [1170, 1676]) {
    for (let s = zs; s < zs + 56; s += 7) {
      const i = branchSampleAt(main, s * sc);
      const sm = main.samples[i];
      const inner = sideSign(i);
      for (const side of [1, -1]) {
        if (side === inner || rand() < 0.25) continue;
        const [x, z] = lateralPt(sm, side * (sm.w / 2 + SHOULDER + SAFE + 0.6 + rand() * 1.2));
        if (blocked(grid, x, gy(x, z), z, 1, 1.5, 0, sm.s)) continue;
        const yaw = rand() * 6.28;
        const size = jit(1.2);
        if (inTunnel(i)) continue; // sobre el techo de la cripta no se ven desde la Pista, pero su halo colgaba adentro
        L.candles.add(x, seat(x, z, 0.8), z, yaw, size);
        taken.push({ x, z, r: 1.2 });
        halos.push(x, gy(x, z) + 0.9, z);
      }
    }
  }
  // Las velas de los landmarks de la cripta.
  for (const lm of DATA.landmarks) {
    if (lm.kind !== 'candles') continue;
    const [x, z] = pushOut(lm.x, lm.z, 0);
    if (inTunnel(nearestMain(x, z).i, 6) || blocked(grid, x, gy(x, z), z, 1, 1.5, 0, -1000)) continue;
    L.candles.add(x, seat(x, z, 0.8), z, rand() * 6.28, jit(1.3));
    halos.push(x, gy(x, z) + 0.9, z);
    taken.push({ x, z, r: 1.2 });
  }

  // Ambientación de ritmo: braseros afuera de las curvas, estandartes en las rectas y sobre los muros de los tramos
  // elevados, escombros y vidrieras rotas al costado. Procedural, con la paleta de la Catedral; cada tipo es un solo
  // InstancedMesh con colores por vértice (y el mismo material toon), para no sumar draw calls.
  const rd = rng(4242); // su propia semilla: no corre el azar del resto de la ambientación
  const dress = { brazier: [] as THREE.Matrix4[], banner: [] as THREE.Matrix4[], rubble: [] as THREE.Matrix4[], glass: [] as THREE.Matrix4[] };
  const fireTops: { x: number; y: number; z: number }[] = [];
  const place = (list: THREE.Matrix4[], x: number, y: number, z: number, yaw: number, s = 1): void => {
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw), new THREE.Vector3(s, s, s)));
  };
  const free = (x: number, z: number, r: number): boolean => taken.every((t) => Math.hypot(t.x - x, t.z - z) > r + t.r);
  const surfaceAt = (sm: TrackSample, lat: number): number => sm.y - lat * Math.tan(sm.bank);
  const otherRoad = (x: number, z: number, sm: TrackSample): boolean => blocked(grid, x, GROUND_Y, z, 1, 400, 0, sm.s);
  const DSTEP = 6;
  const piles: { x: number; z: number; size: number }[] = [];
  for (let s = 10; s < main.length - 6; s += DSTEP) {
    const i = branchSampleAt(main, s);
    const sm = main.samples[i];
    if (inTunnel(i, 24)) continue;
    const k = Math.round(s / DSTEP);
    const inner = sideSign(i);
    const low = sm.y < 2.5;
    const high = sm.y > 5;
    // Brasero en el lado de afuera de la curva (cada ~30 m).
    if (inner !== 0 && k % 5 === 0 && (low || high)) {
      const side = -inner;
      const lat = low ? EDGE(sm) + 1.2 : sm.w / 2 + SHOULDER_W + WALL_T + 0.65; // elevado: el zócalo es una ménsula metida en el canto de la losa
      const [x, z] = lateralPt(sm, side * lat);
      const y = low ? seat(x, z, 0.8) : surfaceAt(sm, side * lat) - 0.9;
      if ((low ? !blocked(grid, x, gy(x, z), z, 1.4, 4, 0, sm.s) : !otherRoad(x, z, sm)) && free(x, z, 1.4)) {
        place(dress.brazier, x, y, z, rd() * 6.28);
        fireTops.push({ x, y: y + 3.6, z });
        taken.push({ x, z, r: 1.4 });
      }
    }
    // Estandarte: en las rectas bajas, a un costado y alternando; en los tramos elevados, sobre el muro de afuera.
    if (k % 6 === 3 && (high || (low && inner === 0))) {
      const side = inner !== 0 ? -inner : k % 12 === 3 ? 1 : -1;
      const lat = high ? sm.w / 2 + SHOULDER_W + WALL_T / 2 : EDGE(sm) + 0.8;
      const [x, z] = lateralPt(sm, side * lat);
      const y = high ? surfaceAt(sm, side * lat) + 0.7 : seat(x, z, 0.3);
      if ((high ? !otherRoad(x, z, sm) : !blocked(grid, x, gy(x, z), z, 2.6, 8, 0, sm.s)) && free(x, z, 2.6)) {
        const yaw = Math.atan2(side * sm.tx, side * sm.tz) + Math.PI / 2; // +X del modelo hacia afuera
        if (live.has('banner')) live.add('banner', x, y, z, yaw, high ? 0.85 : 1.15);
        else place(dress.banner, x, y, z, yaw, high ? 0.85 : 1);
        taken.push({ x, z, r: 2.6 });
      }
    }
    if (!low) continue;
    // Escombros: pilas de piedra caída fuera de la banquina.
    if (rd() < 0.45) {
      const side = rd() < 0.5 ? 1 : -1;
      const [x, z] = lateralPt(sm, side * (EDGE(sm) + 0.8 + rd() * 2.6));
      const y = gy(x, z);
      if (!blocked(grid, x, y, z, 1.8, 2, 0, sm.s) && free(x, z, 1.6)) {
        const yaw = rd() * 6.28;
        const size = 0.7 + rd() * 0.7;
        // Dos pilas que se tocan se veían como piedras cruzadas; en las laderas, media pila quedaba en el aire.
        if (piles.every((p) => Math.hypot(p.x - x, p.z - z) > 1.9 * (p.size + size))) {
          piles.push({ x, z, size });
          place(dress.rubble, x, seat(x, z, 1.7 * size) - 0.2 * size, z, yaw, size);
        }
        taken.push({ x, z, r: 1.6 });
      }
    }
    // Vidriera rota apoyada contra la nave, de cara a la Pista (cada ~80 m).
    if (k % 13 === 7) {
      const side = inner !== 0 ? -inner : rd() < 0.5 ? 1 : -1;
      const [x, z] = lateralPt(sm, side * (EDGE(sm) + 1.4));
      const y = gy(x, z);
      if (!blocked(grid, x, y, z, 1.8, 4, 0, sm.s) && free(x, z, 1.8)) {
        place(dress.glass, x, seat(x, z, 1.2), z, yawToward(sm.x - x, sm.z - z) + (rd() - 0.5) * 0.5, 0.9 + rd() * 0.3);
        taken.push({ x, z, r: 1.8 });
      }
    }
  }

  // Estandartes (B-04c) a los dos lados de la recta, sobre los muros y con el paño hacia afuera.
  const poles: { x: number; z: number }[] = [];
  if (live.has('banner')) {
    for (let s = -190; s < 185; s += 21) {
      const sm = main.samples[branchSampleAt(main, s < 0 ? s + main.length : s)];
      for (const side of [1, -1]) {
        const lat = side * (sm.w / 2 + SHOULDER_W + WALL_T / 2);
        const [x, z] = lateralPt(sm, lat);
        if (!free(x, z, 1) || otherRoad(x, z, sm)) continue;
        live.add('banner', x, surfaceAt(sm, lat) + 0.6, z, Math.atan2(side * sm.tx, side * sm.tz) + Math.PI / 2, 0.9);
        poles.push({ x, z });
      }
    }
  }

  // Cripta por afuera (B-04b): una fachada en cada boca y, encima, lo que queda de la nave: cúpula, arcada y lápidas.
  if (tunnel) {
    for (const [iP, dir] of [[iT0, -1], [iT1, 1]] as const) {
      const sm = main.samples[iP];
      // El dintel, plano, sobre el punto más alto que piden la calzada peraltada y su banquina en el fondo de la fachada.
      let y = -Infinity;
      let half = 0;
      for (let k = 0; k <= 4; k++) {
        const o = main.samples[iP + dir * k];
        const h = o.w / 2 + SHOULDER_W + WALL_T;
        half = Math.max(half, h);
        y = Math.max(y, cryptRoofY(o, h), cryptRoofY(o, -h), cryptRoofY(o, 0));
      }
      const yaw = yawToward(dir * sm.tx, dir * sm.tz); // frente (+Z) hacia afuera de la cripta
      const wide = (half + 0.35) / 10;
      live.add('crypt_facade', sm.x, y + 0.05, sm.z, yaw, [wide, 1, 1]);
      if (live.has('crypt_facade')) for (const side of [1, -1]) {
        const [lx, lz] = lateralPt(sm, side * 14.6 * wide);
        halos.push(lx + dir * sm.tx * 5.4, y + 1.05, lz + dir * sm.tz * 5.4);
      }
    }
    // [s desde la entrada, lateral, giro, escala]
    const over = (piece: 'crypt_dome' | 'crypt_ruin' | 'crypt_graves', list: number[][]): void => {
      for (const [ds, lat, turned, size] of list) {
        const sm = main.samples[branchSampleAt(main, tunnel.from * sc + ds)];
        const [x, z] = lateralPt(sm, lat);
        if (Math.abs(gy(x, z) - GROUND_Y) > 0.4) continue; // sobre la ladera de la trinchera no se apoya nada
        live.add(piece, x, GROUND_Y, z, yawToward(sm.tx, sm.tz) + turned, size);
      }
    };
    over('crypt_dome', [[62, 34, 0.6, 1.25]]);
    over('crypt_ruin', [[16, 27, 1.35, 1], [36, 30, 1.7, 1.1], [18, -27, -1.5, 1.1], [44, -29, -1.75, 0.95], [70, -30, -1.3, 1.15], [98, -28, -1.6, 1], [100, 30, 1.5, 1.05]]);
    const rg = rng(909);
    const graves: number[][] = [];
    for (let ds = -46; ds < 176; ds += 8.5) for (const side of [1, -1]) {
      const inside = ds > 6 && ds < 122;
      graves.push([ds + rg() * 4, side * (inside ? 9 + rg() * 12 : 21 + rg() * 8), (rg() - 0.5) * 1.2 + (ds < 60 ? Math.PI : 0), 0.95 + rg() * 0.4]);
    }
    over('crypt_graves', graves);
  }

  // Cuervos (B-04c) sobre los muros de los tramos bajos, en bandadas; levantan vuelo hacia afuera de la Pista.
  if (live.has('crow')) {
    const rc = rng(77);
    for (const [s0, side] of [[34, 1], [98, -1], [152, 1], [288, 1], [470, -1], [1072, 1], [1120, 1], [1250, -1], [1330, 1], [1470, -1], [1545, 1], [1752, -1], [1815, 1], [1880, -1], [1936, 1]]) {
      const perches: [number, number, number, number][] = [];
      let out: TrackSample | null = null;
      for (let j = 0; j < 3; j++) {
        const sm = main.samples[branchSampleAt(main, (s0 + j * (1.5 + rc())) * sc)];
        const lat = side * (sm.w / 2 + SHOULDER_W + WALL_T / 2 + 0.2);
        const [x, z] = lateralPt(sm, lat);
        const along = yawToward(sm.tx, sm.tz) + (rc() < 0.5 ? 0 : Math.PI) + (rc() - 0.5) * 0.16;
        if (otherRoad(x, z, sm) || poles.some((p) => Math.hypot(p.x - x, p.z - z) < 1.6)) continue;
        perches.push([x, surfaceAt(sm, lat) + 0.7, z, along]);
        out ??= sm;
      }
      if (out) live.flock(perches, side * out.tz, -side * out.tx);
    }
  }
  live.build(group);

  for (const l of Object.values(L)) if (l.count > 0) l.build(chunks, group);

  // Piedra auxiliar: vigas, fundición y brasero (cajas y conos con un material toon simple) -----------------
  const beamMat = new THREE.MeshToonMaterial({ color: 0x6a3a22 });
  if (beams.length) {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), beamMat, beams.length);
    const m = new THREE.Matrix4();
    beams.forEach((b, i) => im.setMatrixAt(i, m.compose(new THREE.Vector3(b.x, b.y, b.z), new THREE.Quaternion(), new THREE.Vector3(b.sx, b.sy, b.sz))));
    im.castShadow = !quality.ownShadowsOnly;
    group.add(im);
  }
  const foundry = DATA.landmarks.find((l) => l.kind === 'foundry');
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(PAL.ember).multiplyScalar(2.2) }); // más de 1: resplandece
  if (foundry) {
    const hall = new THREE.Mesh(new THREE.BoxGeometry(foundry.w ?? 120, 14, 10), new THREE.MeshToonMaterial({ color: 0x2f2a26 }));
    hall.position.set(foundry.x, GROUND_Y + 7, foundry.z - 28);
    group.add(hall);
    const slits = new THREE.InstancedMesh(new THREE.BoxGeometry(5, 2.2, 0.3), glowMat, 9);
    const m = new THREE.Matrix4();
    for (let k = 0; k < 9; k++) slits.setMatrixAt(k, m.makeTranslation(foundry.x - 50 + k * 12.5, GROUND_Y + 5, foundry.z - 22.9));
    group.add(slits);
  }
  // Brasero central de la Galería: poste con colisión (track.gores, kind 'post') sobre la cubierta.
  const post = track.gores.find((g) => g.kind === 'post')?.pts[0];
  const brazier = post ? { x: post.x, y: post.y, z: post.z, k: post.hw / 1.1 } : undefined; // k: escala según el radio de colisión
  const stoneMat = new THREE.MeshToonMaterial({ color: 0x4a3f36 });
  if (brazier) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 1.1, 10), stoneMat);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.0, 1.0, 10), new THREE.MeshToonMaterial({ color: 0x2f2620 }));
    const fire = new THREE.Mesh(new THREE.ConeGeometry(1.2, 2.8, 8), glowMat);
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.9, 7), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd27a).multiplyScalar(2.4) }));
    const k = brazier.k;
    for (const [m, up] of [[base, 0.55], [bowl, 1.6], [fire, 3.5], [core, 3.2]] as const) {
      m.position.set(brazier.x, brazier.y + up * k, brazier.z);
      m.scale.setScalar(k);
      m.name = 'brazier'; // obstáculo con colisión propia (poste)
    }
    group.add(base, bowl, fire, core);
    halos.push(brazier.x, brazier.y + 3.6 * brazier.k, brazier.z);
  }
  // Piezas de ambientación (instancias de arriba): geometrías unidas con color por vértice.
  {
    const tint = (g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
      const ng = g.index ? g.toNonIndexed() : g;
      if (ng !== g) g.dispose();
      const c = new THREE.Color(hex);
      const col = new Float32Array(ng.attributes.position.count * 3);
      for (let v = 0; v < col.length; v += 3) col.set([c.r, c.g, c.b], v);
      ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return ng;
    };
    const join = (parts: [THREE.BufferGeometry, number][]): THREE.BufferGeometry => {
      const gs = parts.map(([g, hex]) => tint(g, hex));
      const out = mergeGeometries(gs);
      gs.forEach((g) => g.dispose());
      return out;
    };
    const IRON = 0x2b2420, BRONZE = 0x8a6a2e, STONE = 0x4a3f36, STONE2 = 0x5d4e42, STONE3 = 0x3a322c;
    const geos = {
      brazier: join([
        [new THREE.BoxGeometry(1.4, 0.4, 1.4).translate(0, 0.2, 0), STONE3],
        [new THREE.CylinderGeometry(0.36, 0.5, 1.8, 8).translate(0, 1.3, 0), STONE],
        [new THREE.CylinderGeometry(0.95, 0.5, 0.65, 10).translate(0, 2.5, 0), IRON],
        [new THREE.CylinderGeometry(1.02, 1.02, 0.14, 10).translate(0, 2.84, 0), BRONZE],
      ]),
      banner: join([
        [new THREE.CylinderGeometry(0.1, 0.14, 7.4, 6).translate(0, 3.7, 0), IRON],
        [new THREE.ConeGeometry(0.22, 0.6, 6).translate(0, 7.7, 0), BRONZE],
        [new THREE.BoxGeometry(2.5, 0.14, 0.14).translate(1.15, 6.95, 0), IRON],
        [new THREE.BoxGeometry(1.7, 4.2, 0.06).translate(1.25, 4.75, 0), 0x7a1c16],
        [new THREE.BoxGeometry(1.76, 0.28, 0.09).translate(1.25, 2.8, 0), 0xa8823a],
        [new THREE.BoxGeometry(0.55, 0.55, 0.09).rotateZ(Math.PI / 4).translate(1.25, 5.3, 0), 0xa8823a],
      ]),
      rubble: join([
        [new THREE.BoxGeometry(1.7, 0.9, 1.1).rotateY(0.4).rotateZ(0.12).translate(0, 0.4, 0), STONE2],
        [new THREE.BoxGeometry(1.0, 0.7, 0.8).rotateY(-0.7).rotateX(0.3).translate(0.9, 0.3, 0.8), STONE],
        [new THREE.DodecahedronGeometry(0.55).translate(-0.9, 0.35, 0.5), STONE3],
        [new THREE.CylinderGeometry(0.55, 0.55, 1.0, 8).rotateZ(Math.PI / 2).rotateY(1.1).translate(-0.3, 0.5, -0.9), STONE2],
        [new THREE.BoxGeometry(0.6, 1.4, 0.6).rotateZ(-0.5).translate(0.4, 1.0, -0.2), STONE],
      ]),
      glass: join([
        // Marco de hierro con arco en punta (sin una esquina: rota), vidrios de colores y un pie de piedra.
        [new THREE.BoxGeometry(0.18, 3.6, 0.18).translate(-1.1, 1.8, 0), IRON],
        [new THREE.BoxGeometry(0.18, 2.6, 0.18).translate(1.1, 1.3, 0), IRON],
        [new THREE.BoxGeometry(2.38, 0.18, 0.18).translate(0, 0.1, 0), IRON],
        [new THREE.BoxGeometry(0.12, 3.5, 0.14).translate(0, 1.85, 0), IRON],
        [new THREE.BoxGeometry(1.4, 0.18, 0.18).rotateZ(-0.62).translate(-0.55, 4.0, 0), IRON],
        [new THREE.BoxGeometry(1.0, 1.6, 0.05).translate(-0.55, 1.0, 0), 0x8e2a1e],
        [new THREE.BoxGeometry(1.0, 1.6, 0.05).translate(0.55, 1.0, 0), 0x2c4a78],
        [new THREE.BoxGeometry(1.0, 1.6, 0.05).translate(-0.55, 2.7, 0), 0xc8902e],
        [new THREE.BoxGeometry(0.9, 0.7, 0.05).translate(0.5, 2.15, 0), 0x3e6a34],
        [new THREE.BoxGeometry(2.8, 0.5, 0.9).translate(0, -0.15, 0.25), STONE3],
      ]).rotateX(-0.22),
    };
    const dressMat = new THREE.MeshToonMaterial({ vertexColors: true });
    const fireGeo = join([
      // Lenguas de fuego de distinto alto (no un cono solo) y un núcleo claro.
      [new THREE.ConeGeometry(0.5, 2.1, 5).translate(0, 3.85, 0), PAL.ember],
      [new THREE.ConeGeometry(0.36, 1.4, 5).rotateZ(-0.25).translate(0.38, 3.5, 0.12), 0xff6a1a],
      [new THREE.ConeGeometry(0.34, 1.25, 5).rotateZ(0.3).translate(-0.34, 3.45, -0.18), 0xff6a1a],
      [new THREE.ConeGeometry(0.3, 1.0, 5).rotateX(0.3).translate(0.05, 3.4, 0.38), PAL.ember],
      [new THREE.ConeGeometry(0.3, 1.1, 5).translate(0, 3.4, 0), 0xffd27a],
    ]);
    const m = new THREE.Matrix4();
    const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], shadow: boolean): void => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((mm, j) => im.setMatrixAt(j, m.copy(mm)));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = shadow && !quality.ownShadowsOnly;
      im.receiveShadow = true;
      im.name = name;
      group.add(im);
    };
    add('dress-brazier', geos.brazier, dressMat, dress.brazier, true);
    add('dress-fire', fireGeo, new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.2, 2.2, 2.2) }), dress.brazier, false);
    add('dress-banner', geos.banner, dressMat, dress.banner, true);
    add('dress-rubble', geos.rubble, dressMat, dress.rubble, true);
    add('dress-glass', geos.glass, dressMat, dress.glass, false);
    for (const f of fireTops) halos.push(f.x, f.y, f.z);
  }

  // Suelo de piedra y ceniza: sigue a la Pista donde baja (peraltes, trinchera de la cripta) y se hunde en el foso.
  const stone = stoneTexture();
  const lava = lavaTexture();
  let lavaMesh: THREE.Mesh | null = null;
  if (pitPoly) {
    const rb = roseBr as Branch;
    const lp = corridor(rb, branchSampleAt(rb, rb.holes[0][0]) - 2, branchSampleAt(rb, rb.holes[0][1]) + 2, (sm) => sm.w / 2 + SHOULDER + 7, 2);
    const pos: number[] = [];
    for (let k = 0; k + 1 < lp.l.length; k++) {
      const y = -6;
      const a = lp.l[k], b = lp.l[k + 1], c = lp.r[k + 1], d = lp.r[k];
      pos.push(a[0], y, a[1], d[0], y, d[1], c[0], y, c[1], a[0], y, a[1], c[0], y, c[1], b[0], y, b[1]);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const uv: number[] = [];
    for (let k = 0; k < pos.length; k += 3) uv.push(pos[k], pos[k + 2]);
    lg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    // Con normales: el pase de normales de la tinta no detecta el cambio de variante (sin normales) y la compilaba en
    // plena Carrera, cuando el orden de dibujo lo forzaba (tirón de ~250 ms al ver el foso).
    lg.computeVertexNormals();
    lavaMesh = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ map: lava, side: THREE.DoubleSide, color: new THREE.Color(2, 2, 2) }));
    group.add(lavaMesh);

    // Foso (B-05): las paredes reciben el resplandor de la lava y una costra de escoria rompe los bordes rectos.
    const [h0, h1] = rb.holes[0];
    const dc = rb.samples[Math.min(rb.samples.length - 1, Math.round(h0))].w / 2 + SHOULDER_W + 6; // semiancho plano del foso (terrain)
    const rows: TrackSample[] = [];
    for (let k = branchSampleAt(rb, h0) - 2; k <= branchSampleAt(rb, h1) + 2; k += 2) rows.push(rb.samples[k]);
    const rf = rng(515);
    const gp: number[] = [];
    const gc: number[] = [];
    const STEPS = 6;
    const rocks: THREE.Matrix4[] = [];
    for (const side of [1, -1]) {
      // Resplandor: franja sobre el talud, de la lava hacia arriba, que se apaga.
      const col = rows.map((sm) => Array.from({ length: STEPS + 1 }, (_, j) => {
        const [x, z] = lateralPt(sm, side * (dc + j * 1.5));
        const y = Math.max(-5.95, terrain.seatAt(x, z, 0, cell) + 0.15);
        return { x, y, z, f: Math.pow(THREE.MathUtils.clamp(1 - (y + 6) / 4.6, 0, 1), 1.5) };
      }));
      for (let i = 0; i + 1 < col.length; i++) {
        for (let j = 0; j < STEPS; j++) {
          const q = [col[i][j], col[i + 1][j], col[i + 1][j + 1], col[i][j + 1]];
          for (const v of [q[0], q[1], q[2], q[0], q[2], q[3]]) {
            gp.push(v.x, v.y, v.z);
            gc.push(0.85 * v.f, 0.27 * v.f, 0.03 * v.f);
          }
        }
      }
      // Escoria al pie de la pared y alguna placa suelta adentro.
      for (const sm of rows) {
        for (const [lat, size] of [[dc + 0.4 + rf() * 1.2, 0.9 + rf() * 1.3], [rf() * (dc - 2), rf() < 0.22 ? 0.6 + rf() * 0.9 : 0]]) {
          if (!size) continue;
          const [x, z] = lateralPt(sm, side * lat);
          const rot = new THREE.Quaternion().setFromEuler(new THREE.Euler((rf() - 0.5) * 0.4, rf() * 6.28, (rf() - 0.5) * 0.4));
          rocks.push(new THREE.Matrix4().compose(new THREE.Vector3(x, -6.05, z), rot, new THREE.Vector3(size * (1 + rf() * 0.6), size * (0.25 + rf() * 0.35), size)));
        }
      }
    }
    const glow = new THREE.BufferGeometry();
    glow.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    glow.setAttribute('color', new THREE.Float32BufferAttribute(gc, 3));
    glow.computeVertexNormals();
    const glowMesh = new THREE.Mesh(glow, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    glowMesh.name = 'pit-glow';
    const crust = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1), new THREE.MeshToonMaterial({ color: 0x3a2318, emissive: 0x2a0d03 }), rocks.length);
    rocks.forEach((m, k) => crust.setMatrixAt(k, m));
    crust.computeBoundingSphere();
    crust.name = 'pit-crust';
    group.add(glowMesh, crust);
  }
  const { ground, under } = terrain.mesh(cell, stone);
  stone.repeat.set(1 / 14, 1 / 14);
  group.add(ground, under);

  // Cielo, brasas, humo, halos de las velas ---------------------------------------------------------------------
  const sunDir = new THREE.Vector3(-0.55, 0.42, 0.45).normalize();
  const cx0 = main.samples.reduce((a, sm) => a + sm.x, 0) / main.samples.length;
  const cz0 = main.samples.reduce((a, sm) => a + sm.z, 0) / main.samples.length;
  const sky: Sky = createSky({
    sunDir,
    glowDir: new THREE.Vector3((foundry?.x ?? -110) - cx0, 0, (foundry?.z ?? -300) - cz0),
    haze: new THREE.Color(PAL.fog),
  });
  sky.group.name = 'sky';
  group.add(sky.group);

  const emitters = [
    { x: foundry?.x ?? -110, z: (foundry?.z ?? -300) + 8, sx: 70, sz: 24, y0: GROUND_Y, rise: 30, n: 110 },
    { x: (roseBr ? roseBr.samples[branchSampleAt(roseBr, roseBr.holes[0][0] + 14)].x : -76), z: -226, sx: 12, sz: 9, y0: -5.5, rise: 26, n: 90 },
    { x: brazier?.x ?? 171, z: brazier?.z ?? -126, sx: 2, sz: 2, y0: (brazier?.y ?? GROUND_Y) + 3, rise: 12, n: 20 },
    ...fireTops.map((f) => ({ x: f.x, z: f.z, sx: 1.2, sz: 1.2, y0: f.y + 0.3, rise: 8, n: 5 })), // chispas de los braseros
  ];
  const emberN = emitters.reduce((a, e) => a + e.n, 0);
  const emberPos = new Float32Array(emberN * 3);
  const emberSeed = new Float32Array(emberN * 3);
  const emberEm = new Uint8Array(emberN);
  let ei = 0;
  emitters.forEach((e, k) => {
    for (let j = 0; j < e.n; j++, ei++) {
      emberSeed.set([rand(), rand(), rand()], ei * 3);
      emberEm[ei] = k;
    }
  });
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const emberTex = radialTex('rgba(255,230,160,1)', 'rgba(255,120,30,0)');
  const embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({ map: emberTex, size: 0.4, color: 0xffaa55, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  embers.frustumCulled = false;
  group.add(embers);

  const smoke = smokers.length ? createSmoke(smokers) : null;
  if (smoke) group.add(smoke.mesh);

  if (halos.length) {
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(halos, 3));
    const haloMat = new THREE.PointsMaterial({ map: radialTex('rgba(255,210,120,0.9)', 'rgba(255,140,40,0)'), size: 5, color: 0x8a5a2a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    // El halo es un plano: el muro o la calzada que lo cruzaban lo cortaban con un borde recto. Se dibuja hasta su radio más
    // cerca de la cámara (en el mismo lugar de la pantalla) y se apaga de cerca, donde el corte llegaba a verse igual.
    haloMat.onBeforeCompile = (shader) => {
      shader.vertexShader = 'varying float vNear;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
float haloD = length(mvPosition.xyz);
gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(0.5, 2.5 / haloD)), 1.0);
vNear = smoothstep(4.0, 14.0, haloD);`,
      );
      shader.fragmentShader = 'varying float vNear;\n' + shader.fragmentShader.replace('#include <map_particle_fragment>', '#include <map_particle_fragment>\ndiffuseColor.a *= vNear;');
    };
    haloMat.customProgramCacheKey = () => 'halo';
    const halo = new THREE.Points(hg, haloMat);
    halo.frustumCulled = false;
    group.add(halo);
  }

  // Ceniza en la procesión (Z3, s 1185-1225): copos que bajan y se corren con el viento, a la altura del kart.
  const ASH_N = quality.level === 'low' ? 110 : 240;
  const ashPos = new Float32Array(ASH_N * 3);
  const ashSeed = new Float32Array(ASH_N * 3);
  const ashTurn = new Float32Array(ASH_N);
  const ashCol = new Float32Array(ASH_N * 3);
  for (let k = 0; k < ASH_N * 3; k++) ashSeed[k] = rand();
  for (let k = 0; k < ASH_N; k++) {
    ashTurn[k] = ashSeed[k * 3 + 2] * 6.28;
    new THREE.Color(k % 3 === 0 ? 0x2e2925 : k % 3 === 1 ? 0xd9cfbd : 0xa3968a).toArray(ashCol, k * 3); // carbonizada o gris
  }
  const ashGeo = new THREE.BufferGeometry();
  ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPos, 3));
  ashGeo.setAttribute('color', new THREE.BufferAttribute(ashCol, 3));
  ashGeo.setAttribute('turn', new THREE.BufferAttribute(ashTurn, 1));
  const ashMat = new THREE.PointsMaterial({ map: flakeTexture(), size: 0.3, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false });
  const ashTime = { value: 0 };
  // Cada copo gira y da vueltas a su ritmo, y cerca de la cámara casi desaparece.
  ashMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = ashTime;
    shader.vertexShader = 'attribute float turn;\nuniform float uTime;\nvarying float vTurn;\nvarying float vFlip;\nvarying float vNear;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
vTurn = turn + uTime * (fract(turn) - 0.5) * 3.0;
vFlip = max(0.3, abs(cos(turn * 3.0 + uTime * (1.0 + fract(turn * 7.0)))));
vNear = smoothstep(3.0, 18.0, length(mvPosition.xyz));`,
    );
    shader.fragmentShader = 'varying float vTurn;\nvarying float vFlip;\nvarying float vNear;\n' + shader.fragmentShader.replace(
      '#include <map_particle_fragment>',
      `vec2 pc = gl_PointCoord - 0.5;
pc = mat2(cos(vTurn), -sin(vTurn), sin(vTurn), cos(vTurn)) * pc;
pc.y /= vFlip;
diffuseColor *= texture2D(map, pc + 0.5);
diffuseColor.a *= 0.25 + 0.75 * vNear;`,
    );
  };
  ashMat.customProgramCacheKey = () => 'ash';
  const ash = new THREE.Points(ashGeo, ashMat);
  ash.frustumCulled = false;
  group.add(ash);

  // Atmósfera ------------------------------------------------------------------------------------------------------
  const { scene, ambient, hemi, sun, rim, renderer } = rig;
  const fogOpen = new THREE.Color(PAL.fog);
  const fogCrypt = new THREE.Color(0x4a2e16);
  const fog = new THREE.Fog(fogOpen.clone(), 70, 780);
  scene.fog = fog;
  scene.background = new THREE.Color(PAL.horizon);
  const ambOpen = new THREE.Color(0xe0b88a);
  const ambCrypt = new THREE.Color(0xc08850);
  // Sol bajo y anaranjado contra un relleno frío de cielo con humo: el contraste de temperatura da volumen.
  const sunOpen = new THREE.Color(0xffc06a);
  const skyOpen = new THREE.Color(0x8fa6b4);
  const skyCrypt = new THREE.Color(0xc08850);
  const bounceOpen = new THREE.Color(0x86613a);
  const bounceCrypt = new THREE.Color(0x5a2c14);
  rim.color.set(0xff7a45); // resplandor de la fundición, desde atrás
  kartLight.rim.value.set(1.1, 0.62, 0.34);
  setupSunShadow(sun, renderer);
  scene.add(sun.target);

  let clock = 0;
  return {
    group,
    update(dt, fx, fy, fz, karts): void {
      clock += dt;
      // Luz más baja en la cripta (el suelo de la nave queda arriba).
      const dark = THREE.MathUtils.clamp((-fy - 1.5) / 3, 0, 1);
      fog.color.copy(fogOpen).lerp(fogCrypt, dark);
      fog.near = 70 - 60 * dark;
      fog.far = 780 - 600 * dark;
      ambient.color.copy(ambOpen).lerp(ambCrypt, dark);
      ambient.intensity = 0.25 + 0.75 * dark;
      hemi.color.copy(skyOpen).lerp(skyCrypt, dark);
      hemi.groundColor.copy(bounceOpen).lerp(bounceCrypt, dark);
      hemi.intensity = 1.5 - 0.4 * dark;
      rim.intensity = 0.7 * (1 - dark);
      rim.target.position.set(fx, fy, fz);
      rim.position.set(fx + 60, fy + 30, fz - 70);
      rim.target.updateMatrixWorld();
      sun.color.copy(sunOpen);
      sun.intensity = 4.2 * (1 - dark) + 0.8 * dark;
      aimSun(sun, sunDir, fx, fy, fz);
      sky.update(dt, fx, fz);
      // Dentro de la cripta, el cielo que se ve por la boca de salida se pierde en la niebla como todo lo demás: sin esto
      // quedaba una franja clara flotando al fondo, a más de 100 m.
      let veil = 0;
      if (dark > 0 && iT1 > iT0) {
        let near = iT0;
        let bd = Infinity;
        for (let i = iT0; i <= iT1; i++) {
          const d = (main.samples[i].x - fx) ** 2 + (main.samples[i].z - fz) ** 2;
          if (d < bd) {
            bd = d;
            near = i;
          }
        }
        const inside = main.samples[near].s - main.samples[iT0].s; // la cámara entra 5 m después que el kart
        const left = main.samples[iT1].s - main.samples[near].s;
        veil = THREE.MathUtils.smoothstep(inside, 6, 14) * THREE.MathUtils.smoothstep(left * 1.4, fog.near, fog.far);
      }
      sky.veil(fog.color, veil);
      for (const c of chunks) {
        const d = Math.hypot(c.cx - fx, c.cz - fz);
        for (const g of c.groups) g.obj.visible = d + c.r > g.lo && d - c.r < g.hi;
      }
      if (lavaMesh) (lavaMesh.material as THREE.MeshBasicMaterial).map?.offset.set(clock * 0.012, clock * 0.007);
      // Brasas: suben y se pierden; reaparecen en su emisor.
      const t = clock;
      for (let i = 0; i < emberN; i++) {
        const e = emitters[emberEm[i]];
        const a = emberSeed[i * 3], b = emberSeed[i * 3 + 1], c = emberSeed[i * 3 + 2];
        const life = (t * (0.05 + a * 0.06) + b) % 1;
        emberPos[i * 3] = e.x + (a - 0.5) * e.sx + Math.sin(t * 0.7 + c * 20) * 1.8 + life * 6;
        emberPos[i * 3 + 1] = e.y0 + life * e.rise;
        emberPos[i * 3 + 2] = e.z + (c - 0.5) * e.sz + Math.cos(t * 0.6 + a * 20) * 1.4;
      }
      emberGeo.attributes.position.needsUpdate = true;
      // Ceniza de la procesión.
      for (let i = 0; i < ASH_N; i++) {
        const a = ashSeed[i * 3], b = ashSeed[i * 3 + 1], c = ashSeed[i * 3 + 2];
        const sm = main.samples[branchSampleAt(main, (1180 + a * 52) * sc)];
        const lat = (b - 0.5) * (sm.w + 8);
        const life = (t * (0.12 + c * 0.1) + a * 7) % 1;
        ashPos[i * 3] = sm.x + sm.tz * lat + life * 5 + Math.sin(t * 0.9 + c * 30) * 0.8; // sin arrays por frame
        ashPos[i * 3 + 1] = sm.y + 7 - life * 7.5;
        ashPos[i * 3 + 2] = sm.z - sm.tx * lat + Math.cos(t * 0.7 + a * 30) * 0.8;
      }
      ashGeo.attributes.position.needsUpdate = true;
      ashTime.value = t;
      smoke?.update(t);
      live.update(dt, fx, fz, karts);
    },
    dispose(): void {
      scene.fog = null;
      scene.remove(sun.target);
      sun.castShadow = false;
      renderer.shadowMap.enabled = false;
      ambient.color.set(DEFAULTS.ambient[0]);
      ambient.intensity = DEFAULTS.ambient[1];
      hemi.intensity = rim.intensity = 0;
      sun.color.set(DEFAULTS.sun[0]);
      sun.intensity = DEFAULTS.sun[1];
      sun.position.set(5, 10, 7);
      // Las geometrías y materiales de las piezas son compartidos (caché): solo se libera lo propio.
      const shared = new Set<unknown>(loaded.flatMap((p) => [p.geo, p.hullGeo, p.mat, p.hullMat]));
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.geometry) return;
        if (!shared.has(m.geometry)) m.geometry.dispose();
        // Los carteles llevan un arreglo de materiales (uno por cara).
        for (const mat of [m.material].flat() as (THREE.Material & { map?: THREE.Texture | null })[]) {
          if (shared.has(mat)) continue;
          mat.map?.dispose();
          mat.dispose();
        }
      });
      live.dispose();
      sky.dispose();
      stone.dispose();
      lava.dispose();
    },
  };
}
