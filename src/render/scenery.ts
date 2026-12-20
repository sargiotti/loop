import * as THREE from 'three';
import { quality } from './quality';
import { branchSampleAt, WALL_MARGIN } from '../sim/track';
import type { Branch, Track, TrackSample } from '../sim/track';
import naveData from '../tracks/nave-quemada.json';
import { applyKartLook } from './kart-look';
import { loadModel } from './models';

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
  sun: THREE.DirectionalLight;
  renderer: THREE.WebGLRenderer;
}
export interface Scenery {
  group: THREE.Group;
  update(dt: number, fx: number, fy: number, fz: number): void;
  dispose(): void;
}

const SHOULDER = WALL_MARGIN;
const GROUND_Y = -1; // piso de piedra fuera de la Pista (y la losa de la cripta)
const FLOOR_Y = -9.5; // suelo del foso y de la cripta (track-mesh)
const SAFE = 3; // m libres entre la pared invisible y cualquier pieza

const PAL = { ash: 0x2b2926, horizon: 0x8a6a2e, fog: 0x6e5530, amber: 0xffb15e, ember: 0xff8a2a, candle: 0xffc060 };
const DEFAULTS = { ambient: [0xffffff, 0.6] as const, sun: [0xffffff, 1.2] as const };

// ---- utilidades -------------------------------------------------------------------------------------------

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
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

interface Piece {
  geo: THREE.BufferGeometry;
  hullGeo: THREE.BufferGeometry;
  mat: THREE.Material;
  hullMat: THREE.Material;
  minY: number;
}
const pieces = new Map<string, Promise<Piece>>();

function loadPiece(name: string): Promise<Piece> {
  let p = pieces.get(name);
  if (!p) {
    p = loadModel(`nave/${name}.glb`).then((g) => {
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
      if (!mesh || !hull) throw new Error(`nave/${name}.glb sin malla`);
      const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const hullGeo = hull.geometry.clone().applyMatrix4(mesh.matrixWorld);
      geo.computeBoundingBox();
      return { geo, hullGeo, mat: mesh.material as THREE.Material, hullMat: hull.material as THREE.Material, minY: geo.boundingBox?.min.y ?? 0 };
    });
    pieces.set(name, p);
  }
  return p;
}

interface Chunk { obj: THREE.Group; cx: number; cz: number; max: number }
const CELL = 40;

// Reparte una pieza en chunks espaciales. Hasta 4 repeticiones por chunk son Mesh sueltos; más, InstancedMesh.
class Layer {
  private items: { cell: string; m: THREE.Matrix4; x: number; z: number }[] = [];
  private piece: Piece;
  private opts: { outline: boolean; max: number; shadow?: boolean };
  constructor(piece: Piece, opts: { outline: boolean; max: number; shadow?: boolean }) {
    this.piece = piece;
    this.opts = { ...opts, max: opts.max * quality.sceneryScale, shadow: opts.shadow !== false && !quality.ownShadowsOnly };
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
    for (const list of cells.values()) {
      const g = new THREE.Group();
      const addTo = (geo: THREE.BufferGeometry, mat: THREE.Material, hull: boolean): void => {
        if (list.length <= 4) {
          for (const it of list) {
            const mesh = new THREE.Mesh(geo, mat);
            mesh.matrixAutoUpdate = false;
            mesh.matrix.copy(it.m);
            mesh.castShadow = !hull && this.opts.shadow !== false;
            mesh.receiveShadow = !hull;
            mesh.userData.isOutline = hull;
            g.add(mesh);
          }
        } else {
          const im = new THREE.InstancedMesh(geo, mat, list.length);
          list.forEach((it, i) => im.setMatrixAt(i, it.m));
          im.instanceMatrix.needsUpdate = true;
          im.computeBoundingSphere();
          im.castShadow = !hull && this.opts.shadow !== false;
          im.receiveShadow = !hull;
          im.userData.isOutline = hull;
          g.add(im);
        }
      };
      addTo(this.piece.geo, this.piece.mat, false);
      if (this.opts.outline) addTo(this.piece.hullGeo, this.piece.hullMat, true);
      parent.add(g);
      const cx = list.reduce((a, it) => a + it.x, 0) / list.length;
      const cz = list.reduce((a, it) => a + it.z, 0) / list.length;
      out.push({ obj: g, cx, cz, max: this.opts.max });
    }
  }
}

// ---- geometría de la Pista --------------------------------------------------------------------------------

const lateralPt = (sm: TrackSample, lat: number): [number, number] => [sm.x + sm.tz * lat, sm.z - sm.tx * lat];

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

// ---- cielo, suelo, partículas -----------------------------------------------------------------------------

function makeSky(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(3000, 32, 16);
  const top = new THREE.Color(PAL.ash);
  const hor = new THREE.Color(PAL.horizon);
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = Math.max(0, pos.getY(i) / 3000);
    c.copy(hor).lerp(top, Math.pow(h, 0.55));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, transparent: true });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}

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

function lavaTexture(): THREE.CanvasTexture {
  const rand = rng(11);
  const t = canvasTex(256, (g, s) => {
    g.fillStyle = '#c2400f';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 160; i++) {
      const hot = rand();
      g.fillStyle = hot > 0.4 ? `rgba(255,${170 + rand() * 70},60,0.35)` : `rgba(${110 + rand() * 40},30,8,0.4)`;
      const r = 6 + rand() * 26;
      g.beginPath();
      g.ellipse(rand() * s, rand() * s, r, r * (0.4 + rand() * 0.5), rand() * 3, 0, Math.PI * 2);
      g.fill();
    }
  });
  t.repeat.set(1 / 8, 1 / 8);
  return t;
}

// ---- escenario --------------------------------------------------------------------------------------------

// La carretera gris de track-mesh recibe sombras y se aclara bajo la luz ámbar (el color por vértice se multiplica).
export function dressRoad(road: THREE.Object3D): void {
  road.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.receiveShadow = true;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (!mat.vertexColors) return;
    mat.color.setRGB(2.1, 1.9, 1.7);
    // Adoquines: celdas de ~1,6 m con tono propio y juntas oscuras, por posición en el mundo (sin UV).
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = 'varying vec3 vWPos;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader =
        'varying vec3 vWPos;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
{
  vec2 q = vWPos.xz / 1.0;
  q.x += floor(q.y) * 0.5;
  vec2 id = floor(q);
  vec2 f = fract(q);
  float h = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  float joint = step(min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)), 0.035);
  float flatTop = step(0.6, abs(normalize(cross(dFdx(vWPos), dFdy(vWPos))).y));
  diffuseColor.rgb *= mix(1.0, (0.82 + 0.34 * h) * (1.0 - 0.28 * joint), flatTop);
}`,
        );
    };
    mat.customProgramCacheKey = () => 'nave-road';
  });
}

export async function createScenery(track: Track, rig: SceneryRig): Promise<Scenery> {
  const rand = rng(1337);
  const main = track.branches[0];
  const group = new THREE.Group();
  const chunks: Chunk[] = [];
  const grid = buildGrid(track);
  const sc = track.length / DATA.length;
  const jit = (v: number): number => v * (0.9 + rand() * 0.2);

  const names = ['rose_window', 'bell_tower', 'finish_gantry', 'forge_chimneys', 'iron_bridge', 'column', 'nave_wall', 'candles', 'ossuary_wall', 'bell'];
  const loaded = await Promise.all(names.map(loadPiece));
  const P = Object.fromEntries(names.map((n, i) => [n, loaded[i]])) as Record<string, Piece>;
  const L = {
    rose: new Layer(P.rose_window, { outline: false, max: Infinity }),
    tower: new Layer(P.bell_tower, { outline: false, max: Infinity }),
    gantry: new Layer(P.finish_gantry, { outline: true, max: Infinity }),
    chim: new Layer(P.forge_chimneys, { outline: false, max: Infinity }),
    bridge: new Layer(P.iron_bridge, { outline: false, max: 150 }),
    column: new Layer(P.column, { outline: false, max: 90 }),
    wall: new Layer(P.nave_wall, { outline: false, max: 75, shadow: false }),
    farWall: new Layer(P.nave_wall, { outline: false, max: 280, shadow: false }),
    farColumn: new Layer(P.column, { outline: false, max: 280, shadow: false }),
    candles: new Layer(P.candles, { outline: false, max: 130 }),
    ossuary: new Layer(P.ossuary_wall, { outline: false, max: 140 }),
    bell: new Layer(P.bell, { outline: true, max: 170 }),
  };
  const halos: number[] = []; // x, y, z de cada vela con halo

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
  for (const lm of DATA.landmarks) {
    if (lm.kind === 'tower') L.tower.add(lm.x, GROUND_Y, lm.z, facing(lm.x, lm.z) + 0.5, lm.h ?? 50);
    else if (lm.kind === 'chimney') L.chim.add(lm.x, GROUND_Y, lm.z, lm.id.startsWith('coro') ? yawToward(-lm.x, -lm.z) : yawToward(0, 1), lm.h ?? 40);
    else if (lm.kind === 'column' || lm.kind === 'candles') {
      const idx = nearestMain(lm.x, lm.z).i;
      if (!inTunnel(idx, 6)) continue; // las del túnel las pone la sección de la cripta, sobre su piso
    }
  }

  // Pórtico de largada y meta, sobre la línea (frente hacia los karts que llegan).
  {
    const s0 = main.samples[0];
    const w = s0.w + 4;
    L.gantry.add(s0.x, GROUND_Y, s0.z, yawToward(-s0.tx, -s0.tz), w);
  }

  // Rosetón sobre la salida del foso (ruta B): el arco encuadra el camino de aterrizaje.
  const roseBr = track.branches.find((b) => b.id === 'roseton');
  let pitPoly: { l: [number, number][]; r: [number, number][] } | null = null;
  if (roseBr && roseBr.holes[0]) {
    const [h0, h1] = roseBr.holes[0];
    const i0 = branchSampleAt(roseBr, h0);
    const i1 = branchSampleAt(roseBr, h1);
    pitPoly = corridor(roseBr, i0, i1, (sm) => sm.w / 2 + SHOULDER + 5, 2);
    const iw = branchSampleAt(roseBr, h1 + 40);
    const sm = roseBr.samples[iw];
    L.rose.add(sm.x, GROUND_Y, sm.z, yawToward(-sm.tx, -sm.tz), 52, 40, 40);
  }

  // Muros de la nave y columnas de borde a los costados de los tramos bajos -----------------------------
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
      if (blocked(grid, x, GROUND_Y, z, 7.5, size, 0, sm.s)) continue;
      L.wall.add(x, GROUND_Y, z, yawToward(sm.x - x, sm.z - z) + (rand() - 0.5) * 0.05, size);
      // Columna delante del muro, sobre el borde de la nave.
      if (!high && Math.floor(s / WALL_STEP) % 3 === 0) {
        const csz = jit(9);
        const [cx, cz] = lateralPt(sm, side * (EDGE(sm) + 1.6));
        if (!blocked(grid, cx, GROUND_Y, cz, 2.2, csz, 0, sm.s)) L.column.add(cx, GROUND_Y, cz, yawToward(sm.x - cx, sm.z - cz), csz);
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
    if (blocked(grid, x, GROUND_Y, z, size * 0.5, size, 0, sm.s)) continue;
    (wall ? L.farWall : L.farColumn).add(x, GROUND_Y, z, yawToward(sm.x - x, sm.z - z) + (rand() - 0.5) * 0.6, size);
  }

  // Puentes de hierro bajo los tramos elevados -----------------------------------------------------------
  track.branches.forEach((br, bi) => {
    for (let s = 8; s < br.length; s += 16) {
      const i = branchSampleAt(br, s);
      const sm = br.samples[i];
      if (sm.y < 3 || br.holes.some(([a, b]) => s > a - 16 && s < b + 4)) continue;
      if (blocked(grid, sm.x, GROUND_Y, sm.z, 6, sm.y, bi, sm.s)) continue;
      const top = sm.y - 1.05;
      const sy = Math.min(28, Math.max(10, (top - GROUND_Y) / 0.62));
      L.bridge.add(sm.x, top - 0.62 * sy, sm.z, Math.atan2(-sm.tz, sm.tx), 16, sy, Math.min(8, sm.w * 0.5));
    }
  });

  // Campanas colgando de vigas, a los lados del rosetón ---------------------------------------------------
  const beams: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
  if (roseBr) {
    for (const d of [18, 34, 50]) {
      const sm = roseBr.samples[branchSampleAt(roseBr, d)];
      for (const side of [1, -1]) {
        const lat = sm.w / 2 + SHOULDER + SAFE + 1.2;
        const [px, pz] = lateralPt(sm, side * lat);
        const topY = sm.y + 13;
        beams.push({ x: px, y: (topY + GROUND_Y) / 2, z: pz, sx: 1.1, sy: topY - GROUND_Y, sz: 1.1 });
        // Viga de lado a lado del poste hacia el vecino a lo largo de la Pista.
        const [bx, bz] = [px + sm.tx * 8, pz + sm.tz * 8];
        beams.push({ x: bx, y: topY, z: bz, sx: Math.abs(sm.tx) * 17 + Math.abs(sm.tz), sy: 1, sz: Math.abs(sm.tz) * 17 + Math.abs(sm.tx) });
        L.bell.add(bx, topY - 3.6, bz, rand() * 6.28, jit(2.8));
      }
    }
  }

  // Cripta: columnas, osarios y velas dentro del túnel -----------------------------------------------------
  const roofY = GROUND_Y;
  if (tunnel) {
    for (let s = tunnel.from * sc - 8; s < tunnel.to * sc + 8; s += 16) {
      const i = branchSampleAt(main, s);
      const sm = main.samples[i];
      for (const side of [1, -1]) {
        const csz = roofY - FLOOR_Y - 0.4;
        const lat = sm.w / 2 + SHOULDER + SAFE + 1.2;
        const [x, z] = lateralPt(sm, side * lat);
        L.column.add(x, FLOOR_Y, z, yawToward(sm.x - x, sm.z - z), csz * 0.98, csz * 0.98 * 0.95, csz * 0.98);
        const [vx, vz] = lateralPt(sm, side * (lat - 2.2));
        L.candles.add(vx, FLOOR_Y, vz, rand() * 6.28, jit(1.3));
        halos.push(vx, FLOOR_Y + 0.9, vz);
      }
    }
    for (let s = tunnel.from * sc - 8; s < tunnel.to * sc + 8; s += 4.6) {
      const i = branchSampleAt(main, s);
      const sm = main.samples[i];
      for (const side of [1, -1]) {
        const lat = sm.w / 2 + SHOULDER + 8 - 0.6;
        const [x, z] = lateralPt(sm, side * lat);
        L.ossuary.add(x, FLOOR_Y, z, yawToward(sm.x - x, sm.z - z), 6.6);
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
        if (blocked(grid, x, GROUND_Y, z, 1, 1.5, 0, sm.s)) continue;
        L.candles.add(x, GROUND_Y, z, rand() * 6.28, jit(1.2));
        halos.push(x, GROUND_Y + 0.9, z);
      }
    }
  }
  // Las velas de los landmarks de la cripta.
  for (const lm of DATA.landmarks) {
    if (lm.kind !== 'candles') continue;
    const [x, z] = pushOut(lm.x, lm.z, 0);
    if (inTunnel(nearestMain(x, z).i, 6)) continue;
    L.candles.add(x, GROUND_Y, z, rand() * 6.28, jit(1.3));
    halos.push(x, GROUND_Y + 0.9, z);
  }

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
  const glowMat = new THREE.MeshBasicMaterial({ color: PAL.ember });
  if (foundry) {
    const hall = new THREE.Mesh(new THREE.BoxGeometry(foundry.w ?? 120, 14, 10), new THREE.MeshToonMaterial({ color: 0x2f2a26 }));
    hall.position.set(foundry.x, GROUND_Y + 7, foundry.z - 28);
    group.add(hall);
    const slits = new THREE.InstancedMesh(new THREE.BoxGeometry(5, 2.2, 0.3), glowMat, 9);
    const m = new THREE.Matrix4();
    for (let k = 0; k < 9; k++) slits.setMatrixAt(k, m.makeTranslation(foundry.x - 50 + k * 12.5, GROUND_Y + 5, foundry.z - 22.9));
    group.add(slits);
  }
  const brazier = DATA.landmarks.find((l) => l.kind === 'brazier');
  if (brazier) {
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 0.9, 1.2, 8), new THREE.MeshToonMaterial({ color: 0x3a2a20 }));
    const fire = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.4, 7), glowMat);
    bowl.position.set(brazier.x, GROUND_Y + 1.6, brazier.z);
    fire.position.set(brazier.x, GROUND_Y + 3.2, brazier.z);
    group.add(bowl, fire);
    halos.push(brazier.x, GROUND_Y + 3.4, brazier.z);
  }

  // Suelo de piedra y ceniza con huecos para el foso y la trinchera de la cripta -------------------------------
  const stone = stoneTexture();
  const lava = lavaTexture();
  const big = 2400;
  const shape = new THREE.Shape([new THREE.Vector2(-big, -big), new THREE.Vector2(big, -big), new THREE.Vector2(big, big), new THREE.Vector2(-big, big)]);
  const holePoly = (poly: { l: [number, number][]; r: [number, number][] }): THREE.Path =>
    new THREE.Path([...poly.l, ...[...poly.r].reverse()].map(([x, z]) => new THREE.Vector2(x, -z)));
  const wallQuads: number[] = [];
  const addWalls = (poly: { l: [number, number][]; r: [number, number][] }, y0: number, y1: number): void => {
    for (const edge of [poly.l, poly.r]) {
      for (let k = 0; k + 1 < edge.length; k++) {
        const [ax, az] = edge[k];
        const [bx, bz] = edge[k + 1];
        wallQuads.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
      }
    }
    for (const [a, b] of [[poly.l[0], poly.r[0]], [poly.l[poly.l.length - 1], poly.r[poly.r.length - 1]]]) {
      wallQuads.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]);
    }
  };
  let lavaMesh: THREE.Mesh | null = null;
  if (pitPoly) {
    shape.holes.push(holePoly(pitPoly));
    const lp = corridor(roseBr as Branch, branchSampleAt(roseBr as Branch, (roseBr as Branch).holes[0][0]) - 2, branchSampleAt(roseBr as Branch, (roseBr as Branch).holes[0][1]) + 2, (sm) => sm.w / 2 + SHOULDER + 7, 2);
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
    lavaMesh = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ map: lava, color: 0xffd0a0, side: THREE.DoubleSide }));
    group.add(lavaMesh);
    addWalls(corridor(roseBr as Branch, branchSampleAt(roseBr as Branch, (roseBr as Branch).holes[0][0]), branchSampleAt(roseBr as Branch, (roseBr as Branch).holes[0][1]), (sm) => sm.w / 2 + SHOULDER + 5, 2), -6, GROUND_Y);
  }
  // Trinchera de la cripta: tramo de la Pista bajo el nivel del piso, sin el techo (el túnel conserva el suelo).
  {
    let a = -1;
    let b = -1;
    main.samples.forEach((sm, i) => {
      if (sm.y < GROUND_Y + 0.7) {
        if (a < 0) a = i;
        b = i;
      }
    });
    if (a >= 0) {
      const half = (sm: TrackSample): number => sm.w / 2 + SHOULDER + 8;
      const segs: [number, number][] = [];
      if (iT0 > a) segs.push([a - 2, iT0]);
      if (iT1 < b) segs.push([iT1, b + 2]);
      if (!tunnel) segs.push([a - 2, b + 2]);
      for (const [s0, s1] of segs) shape.holes.push(holePoly(corridor(main, s0, s1, half)));
      addWalls(corridor(main, a - 2, b + 2, half), FLOOR_Y, GROUND_Y);
    }
  }
  const gGeo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  gGeo.translate(0, GROUND_Y, 0);
  const ground = new THREE.Mesh(gGeo, new THREE.MeshStandardMaterial({ map: stone, color: 0xd8c4a8, roughness: 1 }));
  ground.receiveShadow = true;
  const under = new THREE.Mesh(gGeo, new THREE.MeshBasicMaterial({ color: 0x1a1410, side: THREE.BackSide }));
  group.add(ground, under);
  if (wallQuads.length) {
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wallQuads, 3));
    const wuv: number[] = [];
    for (let k = 0; k < wallQuads.length; k += 3) wuv.push((wallQuads[k] + wallQuads[k + 2]) * 0.5, wallQuads[k + 1]);
    wg.setAttribute('uv', new THREE.Float32BufferAttribute(wuv, 2));
    wg.computeVertexNormals();
    group.add(new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ map: stone, color: 0x9a8670, roughness: 1, side: THREE.DoubleSide })));
  }

  // Cielo, brasas, humo, halos de las velas ---------------------------------------------------------------------
  const sky = makeSky();
  group.add(sky);

  const emitters = [
    { x: foundry?.x ?? -110, z: (foundry?.z ?? -300) + 8, sx: 70, sz: 24, y0: GROUND_Y, rise: 30, n: 110 },
    { x: (roseBr ? roseBr.samples[branchSampleAt(roseBr, roseBr.holes[0][0] + 14)].x : -76), z: -226, sx: 12, sz: 9, y0: -5.5, rise: 26, n: 90 },
    { x: brazier?.x ?? 171, z: brazier?.z ?? -126, sx: 2, sz: 2, y0: GROUND_Y + 3, rise: 12, n: 20 },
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

  const smokers = DATA.landmarks.filter((l) => l.kind === 'chimney');
  const SMOKE_N = 26;
  const smokePos = new Float32Array(smokers.length * SMOKE_N * 3);
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  const smoke = new THREE.Points(smokeGeo, new THREE.PointsMaterial({ map: radialTex('rgba(150,135,115,0.8)', 'rgba(150,135,115,0)'), size: 16, transparent: true, opacity: 0.45, depthWrite: false }));
  smoke.frustumCulled = false;
  group.add(smoke);

  if (halos.length) {
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(halos, 3));
    const halo = new THREE.Points(hg, new THREE.PointsMaterial({ map: radialTex('rgba(255,210,120,0.9)', 'rgba(255,140,40,0)'), size: 5, color: 0x8a5a2a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.frustumCulled = false;
    group.add(halo);
  }

  // Atmósfera ------------------------------------------------------------------------------------------------------
  const { scene, ambient, sun, renderer } = rig;
  const fogOpen = new THREE.Color(PAL.fog);
  const fogCrypt = new THREE.Color(0x4a2e16);
  const fog = new THREE.Fog(fogOpen.clone(), 70, 780);
  scene.fog = fog;
  scene.background = new THREE.Color(PAL.horizon);
  const ambOpen = new THREE.Color(0xe0b88a);
  const ambCrypt = new THREE.Color(0xc08850);
  const sunDir = new THREE.Vector3(-0.55, 0.42, 0.45).normalize();
  const sunOpen = new THREE.Color(PAL.amber);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const sc2 = sun.shadow.camera;
  sc2.left = sc2.bottom = -48;
  sc2.right = sc2.top = 48;
  sc2.near = 1;
  sc2.far = 260;
  sc2.updateProjectionMatrix();
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.08;
  scene.add(sun.target);

  let clock = 0;
  return {
    group,
    update(dt: number, fx: number, fy: number, fz: number): void {
      clock += dt;
      // Luz más baja en la cripta (el suelo de la nave queda arriba).
      const dark = THREE.MathUtils.clamp((-fy - 1.5) / 3, 0, 1);
      fog.color.copy(fogOpen).lerp(fogCrypt, dark);
      fog.near = 70 - 60 * dark;
      fog.far = 780 - 600 * dark;
      ambient.color.copy(ambOpen).lerp(ambCrypt, dark);
      ambient.intensity = 1.25 - 0.1 * dark;
      sun.color.copy(sunOpen);
      sun.intensity = 2.3 * (1 - dark) + 0.8 * dark;
      sun.target.position.set(fx, fy, fz);
      sun.position.set(fx + sunDir.x * 110, fy + sunDir.y * 110, fz + sunDir.z * 110);
      sun.target.updateMatrixWorld();
      sky.position.set(fx, 0, fz);
      for (const c of chunks) c.obj.visible = Math.hypot(c.cx - fx, c.cz - fz) < c.max + CELL * 0.7;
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
      // Humo de las chimeneas: sube y se corre con el viento.
      smokers.forEach((lm, k) => {
        for (let j = 0; j < SMOKE_N; j++) {
          const o = (k * SMOKE_N + j) * 3;
          const life = (t * 0.06 + j / SMOKE_N + k * 0.37) % 1;
          smokePos[o] = lm.x + life * 55 + Math.sin(life * 9 + j) * 2;
          smokePos[o + 1] = GROUND_Y + (lm.h ?? 40) + life * 28;
          smokePos[o + 2] = lm.z + life * 14 + Math.cos(life * 7 + j) * 2;
        }
      });
      smokeGeo.attributes.position.needsUpdate = true;
    },
    dispose(): void {
      scene.fog = null;
      scene.remove(sun.target);
      sun.castShadow = false;
      renderer.shadowMap.enabled = false;
      ambient.color.set(DEFAULTS.ambient[0]);
      ambient.intensity = DEFAULTS.ambient[1];
      sun.color.set(DEFAULTS.sun[0]);
      sun.intensity = DEFAULTS.sun[1];
      sun.position.set(5, 10, 7);
      // Las geometrías y materiales de las piezas son compartidos (caché): solo se libera lo propio.
      const shared = new Set<unknown>(loaded.flatMap((p) => [p.geo, p.hullGeo, p.mat, p.hullMat]));
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.geometry) return;
        if (!shared.has(m.geometry)) m.geometry.dispose();
        const mat = m.material as THREE.Material & { map?: THREE.Texture | null };
        if (!shared.has(mat)) {
          mat.map?.dispose();
          mat.dispose();
        }
      });
      stone.dispose();
      lava.dispose();
    },
  };
}
