import * as THREE from 'three';
import { SHOULDER_W, WALL_T } from '../sim/track';
import type { Branch, Gore, Track, TrackSample } from '../sim/track';
import type { Terrain } from './terrain';
import { CELL, buildRoadIndex, edgeCover, freeBeyond, overlap, STRIPE_RAISE, stripeLift, stripeSpans, surf, tipSpan } from './road-overlap';
import type { RoadIndex } from './road-overlap';
import { createFloorCoords, FLOOR } from './road-floor';
import type { FloorCoord } from './road-floor';
import { edgeStyles } from './road-edges';
import type { EdgeStyle } from './road-edges';
import { MARK_RAISE, START_CELL, STRIPE_W, SEAM_W, branchRaise, createRoadPoint, createRoadSurface } from './road-surface';

// Malla de la carretera de una Pista 3D (formato 2) armada desde las mismas muestras que la simulación:
// asfalto con altura, peralte y ancho; banquinas (hasta la pared invisible), bordes a rayas, muros bajos,
// rampas amarillas y negras, zonas de aterrizaje, pads de turbo y pilares. Bloqueo gris: el arte temático
// llega en B-02c. Caras planas con color por vértice, en chunks de menos de 20 000 triángulos.

const CHUNK_SAMPLES = 500; // muestras por malla (~30 triángulos por muestra: ~15k)
const SHOULDER = SHOULDER_W; // m de banquina a cada lado, hasta la cara interior del muro
const WALL_H = 0.7;
const HIGH_Y = 6;
const RAIL_H = 1.45;
const SKIRT = 1;
const WALL_FULL = 12; // m: hasta esta caída el faldón llega al suelo (muro de contención)
const WALL_NONE = 16; // m: desde esta caída vuelve al faldón normal (viaducto)
const STRIPE_LEN = 3;
const PILLAR_STEP = 14;
const PILLAR_HALF = 0.8;
const MIN_PILLAR_Y = 2;
const FLOOR_Y = -9.5;

const NAVE_ROAD = {
  asphalt: new THREE.Color(0x3b3a40),
  asphaltAlt: new THREE.Color(0x44434a),
  shoulder: new THREE.Color(0x4a3f38),
  skirt: new THREE.Color(0x2a2a2e),
  wall: new THREE.Color(0x77706a),
  wallTop: new THREE.Color(0x9a928a),
  red: new THREE.Color(0xc23b2e),
  bone: new THREE.Color(0xe8e0cf),
  yellow: new THREE.Color(0xf2c21b),
  black: new THREE.Color(0x151515),
  land: new THREE.Color(0x2f8f6f),
  landAlt: new THREE.Color(0xd8e8d0),
  pad: new THREE.Color(0x35d8ff),
  padAlt: new THREE.Color(0xffffff),
  pillar: new THREE.Color(0x55504c),
  floor: new THREE.Color(0x16120f),
  iron: new THREE.Color(0x2c2825),
  gore: new THREE.Color(0x8a2f26),
  edgeB: new THREE.Color(0xe08a2a),
};
export type RoadPalette = Partial<Record<keyof typeof NAVE_ROAD, number>>;
const CURB_H = 0.14; // m del cordón donde el muro se abre
const BOLLARD_H = 0.75;
const GUARD_H = 0.95; // m de la baranda (estilo `rail`)
let innerWalls = false; // la cara interior de los muros lleva dibujo propio (coordenadas en `road`)
let C = NAVE_ROAD; // colores de la malla que se está armando (createRoadMesh)

type V3 = [number, number, number];

// Acumula triángulos con color plano por cara. `floor` y `coord`: clase de piso y coordenadas de Pista de lo que se agrega
// (ver road-floor); sin `coord`, el piso no lleva dibujo de zona.
class Mesher {
  pos: number[] = [];
  col: number[] = [];
  road: number[] = [];
  zone: number[] = [];
  floor = FLOOR.none;
  coord: ((p: V3) => FloorCoord) | null = null;
  tri(a: V3, b: V3, c: V3, color: THREE.Color): void {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b);
    for (const p of [a, b, c]) {
      const q = this.floor !== FLOOR.none && this.coord ? this.coord(p) : null;
      this.road.push(q?.s ?? 0, q?.lat ?? 0, this.floor, q?.edge ?? 0);
      for (let k = 0; k < 4; k++) this.zone.push(Math.round((q?.zone[k] ?? 0) * 255));
    }
  }
  // Cuadrilátero a-b-c-d en sentido antihorario visto desde afuera.
  quad(a: V3, b: V3, c: V3, d: V3, color: THREE.Color): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }
  // Pared vertical con su dibujo de ladrillo (ver road-floor). `uv` de cada punta: m a lo largo y m bajo el borde.
  wallFace(a: V3, b: V3, c: V3, d: V3, color: THREE.Color, uv: [number, number][], kind = FLOOR.skirt, extra = 0): void {
    const at = this.road.length;
    this.quad(a, b, c, d, color);
    [0, 1, 2, 0, 2, 3].forEach((k, v) => this.road.splice(at + v * 4, 4, uv[k][0], uv[k][1], kind, extra));
  }
  get triangles(): number {
    return this.pos.length / 9;
  }
  build(material: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('road', new THREE.Float32BufferAttribute(this.road, 4));
    g.setAttribute('zone', new THREE.BufferAttribute(new Uint8Array(this.zone), 4, true));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return new THREE.Mesh(g, material);
  }
}

const inHole = (br: Branch, s0: number, s1: number): boolean => br.holes.some(([a, b]) => s1 > a && s0 < b);

function asphaltColor(br: Branch, s: number): THREE.Color {
  for (const z of br.zones) {
    if (s >= z.s0 && s < z.s1) {
      const alt = Math.floor((s - z.s0) / (z.kind === 'ramp' ? 2 : 4)) % 2 === 1;
      return z.kind === 'ramp' ? (alt ? C.black : C.yellow) : alt ? C.landAlt : C.land;
    }
  }
  return Math.floor(s / 10) % 2 === 1 ? C.asphaltAlt : C.asphalt;
}

interface RoadCtx extends RoadIndex {
  terrain?: Terrain;
  coords: ReturnType<typeof createFloorCoords>;
  edges: Track['edges'];
}

// ¿Pasa otra carretera (corredor completo con muros) por debajo de este punto, a más de 3 m?
function roadBelow(ctx: RoadCtx, p: V3): boolean {
  const cx = Math.floor(p[0] / CELL);
  const cz = Math.floor(p[2] / CELL);
  for (let i = cx - 2; i <= cx + 2; i++) {
    for (let j = cz - 2; j <= cz + 2; j++) {
      for (const { sm } of ctx.cells.get(`${i},${j}`) ?? []) {
        if (sm.y > p[1] - 3) continue;
        const dx = p[0] - sm.x;
        const dz = p[2] - sm.z;
        const along = dx * sm.tx + dz * sm.tz;
        if (along > 1.2 || along < -1.2) continue;
        if (Math.abs(dx * sm.tz - dz * sm.tx) <= sm.w / 2 + SHOULDER + WALL_T + 1) return true;
      }
    }
  }
  return false;
}

// Orientada a lo largo de (tx, tz): caja de largo len, ancho wid y alto h con la base en y.
function orientedBox(m: Mesher, x: number, y: number, z: number, tx: number, tz: number, len: number, wid: number, h: number, col: THREE.Color): void {
  const nx = tz;
  const nz = -tx;
  const c = (a: number, l: number, up: number): V3 => [x + tx * a + nx * l, y + up, z + tz * a + nz * l];
  const hl = len / 2;
  const hw = wid / 2;
  m.quad(c(-hl, -hw, h), c(hl, -hw, h), c(hl, hw, h), c(-hl, hw, h), col); // arriba
  m.quad(c(-hl, hw, 0), c(hl, hw, 0), c(hl, hw, h), c(-hl, hw, h), col);
  m.quad(c(hl, -hw, 0), c(-hl, -hw, 0), c(-hl, -hw, h), c(hl, -hw, h), col);
  m.quad(c(hl, hw, 0), c(hl, -hw, 0), c(hl, -hw, h), c(hl, hw, h), col);
  m.quad(c(-hl, -hw, 0), c(-hl, hw, 0), c(-hl, hw, h), c(-hl, -hw, h), col);
}

// Lo que una rama necesita saber de las demás antes de dibujarse. [0] = lado izquierdo (+), [1] = derecho (-).
interface Plan {
  stripe: Float32Array[]; // tramo con borde a rayas (ver `stripeSpans`)
  stripeUp: Float32Array[]; // y a qué altura (ver `stripeLift`)
  edge: Uint8Array[]; // cuánto tapa otra rama el borde del asfalto y la banquina (ver `overlap`)
  shoulder: Uint8Array[];
  wall: boolean[][]; // el tramo i -> i+1 lleva muro
  bottoms: [number, number][]; // hasta dónde baja el faldón
  style: EdgeStyle[][]; // qué se dibuja donde hay muro (ver road-edges)
  open: boolean[][]; // el faldón no llega al suelo: se ve la losa desde abajo
}
const SIDES = [1, -1] as const;
const lastSegment = (br: Branch): number => (br.closed ? br.samples.length : br.samples.length - 1);

function planBranch(br: Branch, bi: number, ctx: RoadCtx): Plan {
  const n = br.samples.length;
  const at = (lat: (w: number) => number): Uint8Array[] => SIDES.map((side) => Uint8Array.from(br.samples, (sm, i) => overlap(ctx, bi, surf(br, i, side * lat(sm.w / 2)))));
  const wallCover = at((w) => w + SHOULDER + WALL_T / 2);
  const bottoms: [number, number][] = [];
  const open: boolean[][] = [];
  for (let i = 0; i < n; i++) {
    const o = br.samples[i].w / 2 + SHOULDER;
    // Faldón exterior: hasta el suelo si la caída es corta (muro de contención), normal si es un viaducto.
    const bot = (side: number): [number, boolean] => {
      const t = surf(br, i, side * (o + WALL_T));
      if (!ctx.terrain || roadBelow(ctx, t)) return [t[1] - SKIRT, true]; // sobre otra carretera: faldón corto, nunca un muro que la cruce
      const ground = ctx.terrain.heightAt(t[0], t[2]);
      const h = ground - 0.6;
      const drop = t[1] - h;
      const k = Math.max(0, Math.min(1, (drop - WALL_FULL) / (WALL_NONE - WALL_FULL)));
      const norm = t[1] - SKIRT;
      const y = Math.min(norm, h) * (1 - k * k * (3 - 2 * k)) + norm * (k * k * (3 - 2 * k));
      return [y, y > ground];
    };
    const l = bot(1);
    const r = bot(-1);
    bottoms.push([l[0], r[0]]);
    open.push([l[1], r[1]]);
  }
  const edge = edgeCover(ctx, br, bi);
  return {
    edge,
    stripe: stripeSpans(ctx, br, bi, edge),
    stripeUp: stripeLift(ctx, br, bi, edge),
    shoulder: at((w) => w + SHOULDER / 2),
    wall: SIDES.map((_, k) => Array.from({ length: lastSegment(br) }, (__, i) => wallCover[k][i] === 0 && wallCover[k][(i + 1) % n] === 0)),
    bottoms,
    style: edgeStyles(br, ctx.edges),
    open,
  };
}

const nearestIndex = (br: Branch, x: number, z: number): number => {
  let best = 0;
  let bd = Infinity;
  br.samples.forEach((sm, i) => {
    const d = (sm.x - x) ** 2 + (sm.z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
};
const lateralOf = (sm: Branch['samples'][number], x: number, z: number): number => (x - sm.x) * sm.tz - (z - sm.z) * sm.tx;

// La isla termina uno o dos metros antes de que cada rama tenga su muro (los dos cortes se calculan distinto): cada muro
// se estira hacia atrás hacia la cara de cierre de la isla mientras no pise la banquina de la otra rama, y donde los dos
// arrancan los une un muro transversal, con el piso que falta hasta la isla.
function closeGores(track: Track, plans: Plan[], ctx: RoadCtx, group: THREE.Group, mat: THREE.Material): void {
  const m = new Mesher();
  for (const g of track.gores) {
    if (g.kind !== 'gore') continue;
    const starts: WallEnd[] = [];
    const edges: V3[] = [];
    const tip = g.pts[0];
    const end = g.pts[g.pts.length - 1];
    for (const [bi, x, z, x0, z0] of [[0, end.ax, end.az, tip.ax, tip.az], [g.branch, end.bx, end.bz, tip.bx, tip.bz]]) {
      const br = track.branches[bi];
      const n = br.samples.length;
      const segs = lastSegment(br);
      const i0 = nearestIndex(br, x, z);
      const k = lateralOf(br.samples[i0], x, z) > 0 ? 0 : 1;
      const sm = br.samples[i0];
      const dir = (x - x0) * sm.tx + (z - z0) * sm.tz > 0 ? 1 : -1;
      const missing: number[] = [];
      for (let step = 0; step < 10; step++) {
        const i = i0 + (dir > 0 ? step : -1 - step);
        if (!br.closed && (i < 0 || i >= segs)) break;
        const seg = ((i % n) + n) % n;
        if (plans[bi].wall[k][seg]) {
          const clear = (j: number): boolean => overlap(ctx, bi, surf(br, j % n, SIDES[k] * (br.samples[j % n].w / 2 + SHOULDER + WALL_T)), 0.1) === 0;
          let first = seg;
          for (const j of missing.reverse()) {
            if (!clear(j) || !clear(j + 1)) break;
            plans[bi].wall[k][j] = true;
            first = j;
          }
          const at = dir > 0 ? first : (first + 1) % n;
          starts.push(wallEnd(br, plans[bi], at, k));
          edges.push(surf(br, at, (SIDES[k] * br.samples[at].w) / 2), surf(br, i0, (SIDES[k] * sm.w) / 2));
          break;
        }
        missing.push(seg);
      }
    }
    if (starts.length < 2) continue;
    const [a, b] = starts;
    const vx = b.in[0] - a.in[0];
    const vz = b.in[2] - a.in[2];
    const len = Math.hypot(vx, vz);
    const away = vz * (end.x - tip.x) - vx * (end.z - tip.z) > 0 ? 1 : -1; // hacia el lado opuesto a la isla
    const back = (e: WallEnd): WallEnd => ({ ...e, out: [e.in[0] + (away * vz * WALL_T) / len, e.in[1], e.in[2] - (away * vx * WALL_T) / len] });
    wallPiece(m, back(a), back(b), away);
    floor(m, [edges[1], edges[0], a.in, b.in, edges[2], edges[3]]);
  }
  if (m.triangles > 0) group.add(Object.assign(m.build(mat), { name: 'gore-walls' }));
}

const FLOOR_SINK = 0.06; // m bajo la calzada: el relleno asoma solo donde ninguna rama tiene piso
// Relleno de banquina: polígono (en cualquier sentido de giro) mirando hacia arriba.
function floor(m: Mesher, pts: V3[]): void {
  const p = pts.map((q) => lift(q, -FLOOR_SINK));
  const c: V3 = [0, 1, 2].map((k) => p.reduce((t, q) => t + q[k], 0) / p.length) as V3;
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    if ((a[2] - c[2]) * (b[0] - c[0]) - (a[0] - c[0]) * (b[2] - c[2]) > 0) m.tri(c, a, b, C.shoulder);
    else m.tri(c, b, a, C.shoulder);
  });
}

// Punta de un tramo de muro: pie de la cara interior y de la exterior, y hasta dónde baja el faldón.
interface WallEnd {
  in: V3;
  out: V3;
  bottom: number;
  high: boolean; // tramo elevado: lleva baranda
  s: number; // m a lo largo, para el dibujo de la pared
  bend: number; // 1 = tramo en curva
}
const lift = (p: V3, up: number): V3 => [p[0], p[1] + up, p[2]];
const mix = (p: V3, q: V3, t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
const mid = (p: V3, q: V3, up: number): V3 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + up, (p[2] + q[2]) / 2];

function wallEnd(br: Branch, plan: Plan, i: number, k: number): WallEnd {
  const n = br.samples.length;
  const near = (d: number): TrackSample => br.samples[br.closed ? (i + d + n) % n : Math.max(0, Math.min(n - 1, i + d))];
  const [p, q] = [near(-6), near(6)];
  const bend = p.tx * q.tx + p.tz * q.tz < Math.cos(0.14) ? 1 : 0;
  const o = br.samples[i].w / 2 + SHOULDER;
  return { in: surf(br, i, SIDES[k] * o), out: surf(br, i, SIDES[k] * (o + WALL_T)), bottom: plan.bottoms[i][k], high: br.samples[i].y > HIGH_Y, s: br.samples[i].s, bend };
}

// Muro bajo entre dos puntas, de la cara interior hacia afuera (la pared invisible llega a esa cara), con su faldón hasta
// el suelo y, en los tramos elevados, el pasamanos. `side` > 0: el muro izquierdo, yendo de `a` a `b`.
function wallPiece(m: Mesher, a: WallEnd, b: WallEnd, side: number): void {
  const face = (p: V3, q: V3, r: V3, s: V3, col: THREE.Color): void => (side > 0 ? m.quad(p, q, r, s, col) : m.quad(p, s, r, q, col));
  const ta = lift(a.in, WALL_H);
  const tb = lift(b.in, WALL_H);
  const ua = lift(a.out, WALL_H);
  const ub = lift(b.out, WALL_H);
  if (innerWalls) {
    const s2 = a.s + Math.hypot(b.in[0] - a.in[0], b.in[2] - a.in[2]);
    const at: [number, number][] = [[a.s, 0], [a.s, WALL_H], [s2, WALL_H], [s2, 0]];
    if (side > 0) m.wallFace(ta, a.in, b.in, tb, C.wall, at, FLOOR.inner, a.bend);
    else m.wallFace(ta, tb, b.in, a.in, C.wall, [at[0], at[3], at[2], at[1]], FLOOR.inner, a.bend);
  } else face(ta, a.in, b.in, tb, C.wall); // cara interior
  face(ta, tb, ub, ua, C.wallTop);
  face(ua, ub, b.out, a.out, C.wall); // cara exterior
  // Del pie al suelo. La longitud se cuenta desde la s de `a`: en el cierre de la vuelta la de `b` vuelve a 0.
  const s1 = a.s + Math.hypot(b.out[0] - a.out[0], b.out[2] - a.out[2]);
  const foot: [V3, V3] = [[a.out[0], a.bottom, a.out[2]], [b.out[0], b.bottom, b.out[2]]];
  const uv: [number, number][] = [[a.s, 0], [s1, 0], [s1, b.out[1] - b.bottom], [a.s, a.out[1] - a.bottom]];
  if (side > 0) m.wallFace(a.out, b.out, foot[1], foot[0], C.skirt, uv);
  else m.wallFace(a.out, foot[0], foot[1], b.out, C.skirt, [uv[0], uv[3], uv[2], uv[1]]);
  if (!a.high) return;
  const r0 = mid(a.in, a.out, RAIL_H);
  const r1 = mid(b.in, b.out, RAIL_H);
  const q0 = mid(a.in, a.out, RAIL_H - 0.22);
  const q1 = mid(b.in, b.out, RAIL_H - 0.22);
  m.quad(q0, q1, r1, r0, C.iron);
  m.quad(q0, r0, r1, q1, C.iron);
}

// En la boca de una ruta B el muro exterior de la principal termina y el de la ruta empieza corrido: une las dos puntas.
// Si la de la principal cae dentro del corredor de la ruta, el cierre va primero por delante de la boca (sin pisarla).
// Baranda que deja ver: dos barras finas de las dos caras; la de arriba lleva el tubo de luz si la Pista lo tiene.
function guardPiece(m: Mesher, a: WallEnd, b: WallEnd): void {
  const s1 = a.s + Math.hypot(b.in[0] - a.in[0], b.in[2] - a.in[2]);
  for (const [y, h, lit] of [[GUARD_H, 0.2, innerWalls], [0.52, 0.09, false]] as const) {
    const [p, q] = [mid(a.in, a.out, y - h), mid(b.in, b.out, y - h)];
    const [r, t] = [mid(b.in, b.out, y), mid(a.in, a.out, y)];
    const kind = lit ? FLOOR.inner : FLOOR.none;
    const uv: [number, number][] = [[a.s, 0.16], [s1, 0.16], [s1, 0.36], [a.s, 0.36]];
    m.wallFace(p, q, r, t, C.iron, uv, kind, a.bend);
    m.wallFace(p, t, r, q, C.iron, [uv[0], uv[3], uv[2], uv[1]], kind, a.bend);
  }
}

// Cordón bajo, en lugar del muro (ver road-edges); con una línea de neón arriba si la Pista la lleva.
function curbPiece(m: Mesher, a: WallEnd, b: WallEnd, side: number): void {
  const face = (p: V3, q: V3, r: V3, s: V3, col: THREE.Color): void => (side > 0 ? m.quad(p, q, r, s, col) : m.quad(p, s, r, q, col));
  const [ta, tb, ua, ub] = [lift(a.in, CURB_H), lift(b.in, CURB_H), lift(a.out, CURB_H), lift(b.out, CURB_H)];
  face(ta, a.in, b.in, tb, C.wall);
  // El tubo del dibujo de los muros va a 0,26 m: acá queda en el medio de la cara de arriba.
  const s1 = a.s + Math.hypot(b.in[0] - a.in[0], b.in[2] - a.in[2]);
  const uv: [number, number][] = [[a.s, 0], [s1, 0], [s1, 0.52], [a.s, 0.52]];
  const top = innerWalls ? FLOOR.inner : FLOOR.none;
  if (side > 0) m.wallFace(ta, tb, ub, ua, C.wallTop, uv, top, a.bend);
  else m.wallFace(ta, ua, ub, tb, C.wallTop, [uv[0], uv[3], uv[2], uv[1]], top, a.bend);
  face(ua, ub, [b.out[0], b.bottom, b.out[2]], [a.out[0], a.bottom, a.out[2]], C.wall);
}

function buildMouthWalls(track: Track, plans: Plan[], group: THREE.Group, mat: THREE.Material): void {
  const main = track.branches[0];
  const m = new Mesher();
  track.branches.forEach((br, bi) => {
    if (br.closed) return;
    const n = br.samples.length;
    for (const atEnd of [false, true]) {
      const tip = atEnd ? n - 1 : 0;
      const gore = track.gores.find((g) => g.kind === 'gore' && g.branch === bi && nearestIndex(br, g.pts[0].x, g.pts[0].z) > n / 2 === atEnd);
      if (!gore) continue;
      const g0 = gore.pts[0];
      const k = lateralOf(br.samples[nearestIndex(br, g0.x, g0.z)], g0.x, g0.z) > 0 ? 1 : 0; // el lado de afuera
      const inward = atEnd ? -1 : 1;
      // Primer tramo con muro de la ruta (hacia adentro) y de la principal (hacia afuera): su punta más cercana.
      let ib = tip;
      while (ib >= 0 && ib < n && !plans[bi].wall[k][inward > 0 ? ib : ib - 1]) ib += inward;
      const nm = main.samples.length;
      const sm = br.samples[tip];
      let im = nearestIndex(main, sm.x, sm.z);
      for (let step = 0; step < 30 && !plans[0].wall[k][atEnd ? im : (im - 1 + nm) % nm]; step++) im = (im - inward + nm) % nm;
      for (let step = 0; step < 30 && plans[0].wall[k][atEnd ? (im - 1 + nm) % nm : im]; step++) im = (im + inward + nm) % nm;
      if (ib < 0 || ib >= n) continue;
      const eb = wallEnd(br, plans[bi], ib, k);
      const em = wallEnd(main, plans[0], im, k);
      const o = sm.w / 2 + SHOULDER;
      const out = Math.min(-0.9, ((em.in[0] - sm.x) * sm.tx + (em.in[2] - sm.z) * sm.tz) * inward) * inward; // m por delante de la boca
      const path = [em, eb];
      if (Math.abs(lateralOf(sm, em.in[0], em.in[2])) < o - 0.05) {
        const at = (lat: number, along: number): V3 => {
          const p = surf(br, tip, lat);
          return [p[0] + sm.tx * along, p[1] + sm.slope * along, p[2] + sm.tz * along];
        };
        path.splice(1, 0, { in: at(SIDES[k] * o, out), out: at(SIDES[k] * (o + WALL_T), out - inward * WALL_T), bottom: Math.min(em.bottom, eb.bottom), high: em.high, s: em.s + Math.abs(out), bend: 0 });
      }
      // Piso entre el muro nuevo y la calzada: los pies del muro y los mismos puntos corridos hacia adentro.
      const inner = (b: Branch, i: number): V3 => surf(b, i, SIDES[k] * (b.samples[i].w / 2 - 0.5));
      floor(m, [...path.map((e) => e.in), inner(br, ib), ...(path.length > 2 ? [inner(br, tip)] : []), inner(main, im)]);
      if (inward < 0) path.reverse(); // siempre en el sentido de la marcha
      for (let j = 0; j + 1 < path.length; j++) wallPiece(m, path[j], path[j + 1], SIDES[k]);
    }
  });
  if (m.triangles > 0) group.add(Object.assign(m.build(mat), { name: 'mouth-walls' }));
}

function buildBranch(br: Branch, bi: number, ctx: RoadCtx, plan: Plan, group: THREE.Group, mat: THREE.Material): void {
  const n = br.samples.length;
  const last = lastSegment(br); // tramos i -> i+1
  const ds = br.length / last;
  const raise = branchRaise(bi);
  for (let c0 = 0; c0 < last; c0 += CHUNK_SAMPLES) {
    const m = new Mesher();
    const c1 = Math.min(last, c0 + CHUNK_SAMPLES);
    for (let i = c0; i < c1; i++) {
      const j = (i + 1) % n;
      const a = br.samples[i];
      const b = br.samples[j];
      if (inHole(br, a.s, a.s + ds)) continue;
      const w0 = a.w / 2;
      const w1 = b.w / 2;
      const o0 = w0 + SHOULDER;
      const o1 = w1 + SHOULDER;
      // Asfalto, banquinas y bordes (cuadriláteros hacia arriba: i,k -> j,k -> j,k+1 -> i,k+1).
      const strip = (l0a: number, l0b: number, l1a: number, l1b: number, col: THREE.Color, up = 0): void =>
        m.quad(surf(br, i, l0a, up + raise), surf(br, j, l1a, up + raise), surf(br, j, l1b, up + raise), surf(br, i, l0b, up + raise), col);
      const road = asphaltColor(br, a.s);
      m.coord = (p) => ctx.coords(bi, i, p);
      const roadKind = road === C.asphalt || road === C.asphaltAlt ? FLOOR.road : FLOOR.painted;
      m.floor = roadKind;
      strip(-w0, w0, -w1, w1, road);
      const stripe = Math.floor(a.s / STRIPE_LEN) % 2 === 0 ? C.red : C.bone;
      const edgeCol = bi > 0 ? (Math.floor(a.s / STRIPE_LEN) % 2 === 0 ? C.edgeB : C.bone) : stripe; // las rutas B llevan el borde naranja
      // Una ruta B no dibuja su banquina sobre la de la principal (en el borde del empalme las losas no coinciden del todo).
      const keep = bi > 0 ? 1 : 2;
      SIDES.forEach((side, k) => {
        // De adentro hacia afuera; `l` y `h` se ordenan para que la cara mire hacia arriba.
        const band = (l0: number, h0: number, l1: number, h1: number, col: THREE.Color, up = 0): void =>
          side > 0 ? strip(l0, h0, l1, h1, col, up) : strip(-h0, -l0, -h1, -l1, col, up);
        m.floor = FLOOR.painted;
        if (plan.shoulder[k][i] < keep || plan.shoulder[k][j] < keep) band(w0, o0, w1, o1, C.shoulder);
        else if (bi > 0 && (plan.shoulder[k][i] < 2 || plan.shoulder[k][j] < 2)) band(w0, o0, w1, o1, C.shoulder, -raise - FLOOR_SINK); // hundida: asoma solo donde la principal tampoco tiene banquina
        m.floor = FLOOR.clean;
        const [t0, t1] = [plan.stripe[k][i * 2], plan.stripe[k][i * 2 + 1]];
        if (t1 > t0) {
          const up = plan.stripeUp[k];
          const at = (inset: number, t: number): V3 => mix(surf(br, i, side * (w0 - inset), up[i]), surf(br, j, side * (w1 - inset), up[j]), t);
          const p = [at(STRIPE_W, t0), at(STRIPE_W, t1), at(0, t1), at(0, t0)];
          if (side > 0) m.quad(p[0], p[1], p[2], p[3], edgeCol);
          else m.quad(p[3], p[2], p[1], p[0], edgeCol);
        }
        if (bi > 0 && plan.edge[k][i] === 2 && plan.edge[k][j] === 2) {
          m.floor = roadKind;
          // La rampa termina antes de la raya de la principal: donde los bordes se juntan, la tapaba.
          const seam = (q: number): number => Math.max(0.02, Math.min(SEAM_W, freeBeyond(ctx, br, bi, q, side, SEAM_W + STRIPE_W) - STRIPE_W));
          const p = [surf(br, i, side * w0, raise), surf(br, j, side * w1, raise), surf(br, j, side * (w1 + seam(j)), -0.02), surf(br, i, side * (w0 + seam(i)), -0.02)];
          if (side > 0) m.quad(p[0], p[1], p[2], p[3], road);
          else m.quad(p[0], p[3], p[2], p[1], road);
        }
        m.floor = FLOOR.none;
        if (!plan.wall[k][i]) return; // ahí cruza otra rama: sin muro ni faldón (lo cubre la isla)
        const ea = wallEnd(br, plan, i, k);
        const eb = wallEnd(br, plan, j, k);
        const style = plan.style[k][i];
        if (style !== 'wall') {
          curbPiece(m, ea, eb, side);
          if (style === 'rail') guardPiece(m, ea, eb);
          // Pilar donde vuelve el muro; en el medio, postes (los de la baranda, más juntos).
          const next = (d: number): EdgeStyle => plan.style[k][br.closed ? (i + d + last) % last : Math.max(0, Math.min(last - 1, i + d))];
          const post = (e: WallEnd, sm: TrackSample, len: number, wid: number, h: number, c: THREE.Color): void => {
            const p = mid(e.in, e.out, 0);
            orientedBox(m, p[0], p[1], p[2], sm.tx, sm.tz, len, wid, h, c);
          };
          const before = next(-1) === 'wall';
          const after = next(1) === 'wall';
          const every = style === 'rail' ? 3 : 5;
          if (before) post(ea, a, 0.7, WALL_T, 1.05, C.wallTop);
          if (after) post(eb, b, 0.7, WALL_T, 1.05, C.wallTop);
          else if (Math.floor((a.s + ds) / every) > Math.floor(a.s / every)) post(eb, b, 0.16, 0.16, style === 'rail' ? GUARD_H : BOLLARD_H, C.iron);
          return;
        }
        wallPiece(m, ea, eb, side);
        // Baranda de hierro en los tramos elevados: un poste cada 4 m.
        if (a.y > HIGH_Y && i % 4 === 0) {
          const base = surf(br, i, side * (o0 + WALL_T / 2), WALL_H);
          orientedBox(m, base[0], base[1], base[2], a.tx, a.tz, 0.16, 0.16, RAIL_H - WALL_H, C.iron);
        }
      });
      // Cara de abajo de la losa donde el faldón no llega al suelo: sin ella, bajo un puente se veía el cielo.
      if (plan.open[i][0] || plan.open[i][1] || plan.open[j][0] || plan.open[j][1]) {
        // Pegada a la losa: con un lado sobre otra carretera y el otro en muro hasta el suelo, seguir el pie de los
        // faldones la dejaba en diagonal, como un telón liso dentro del paso.
        const low = (s: number, k: number, half: number): V3 => lift(surf(br, s, SIDES[k] * (half + WALL_T)), -SKIRT);
        m.quad(low(i, 0, o0), low(j, 0, o1), low(j, 1, o1), low(i, 1, o0), C.skirt);
      }
      // Estribo del paso bajo un puente: la pared de ladrillo donde los dos faldones vuelven a llegar al suelo.
      const closed = (s: number): boolean => !plan.open[s][0] && !plan.open[s][1];
      if (ctx.terrain && closed(i) !== closed(j)) {
        const [at, over, half] = closed(i) ? [i, j, o0] : [j, i, o1];
        if (roadBelow(ctx, surf(br, over, half + WALL_T)) || roadBelow(ctx, surf(br, over, -(half + WALL_T)))) {
          const l = lift(surf(br, at, half + WALL_T), -SKIRT);
          const r = lift(surf(br, at, -(half + WALL_T)), -SKIRT);
          const lb: V3 = [l[0], Math.min(l[1], plan.bottoms[at][0]), l[2]];
          const rb: V3 = [r[0], Math.min(r[1], plan.bottoms[at][1]), r[2]];
          const width = 2 * (half + WALL_T);
          const uv: [number, number][] = [[0, 0], [width, 0], [width, r[1] - rb[1]], [0, l[1] - lb[1]]];
          m.wallFace(l, r, rb, lb, C.skirt, uv); // de las dos caras
          m.wallFace(l, lb, rb, r, C.skirt, [uv[0], uv[3], uv[2], uv[1]]);
        }
      }
      // Raya transversal en la punta de la ruta, donde sobresale de la principal.
      m.floor = FLOOR.clean;
      if (bi > 0 && (i === 0 || i === last - 1)) {
        const [lo, hi] = tipSpan(ctx, br, bi, i > 0);
        const [t, q] = i === 0 ? [i, j] : [j, i]; // la punta y la muestra de adentro
        const at = (lat: number, inset: number): V3 => mix(surf(br, t, lat, raise + STRIPE_RAISE), surf(br, q, (lat * br.samples[q].w) / br.samples[t].w, raise + STRIPE_RAISE), inset / ds);
        for (let l = lo, c = 0; l < hi - 0.01; l += STRIPE_LEN, c++) {
          const h = Math.min(hi, l + STRIPE_LEN);
          const p = [at(l, 0), at(l, STRIPE_W), at(h, STRIPE_W), at(h, 0)];
          const col = c % 2 === 0 ? C.edgeB : C.bone;
          if (i === 0) m.quad(p[0], p[1], p[2], p[3], col);
          else m.quad(p[3], p[2], p[1], p[0], col);
        }
      }
      // Punta de la ruta sobre el asfalto de la principal: la misma rampa, a lo largo.
      m.floor = roadKind;
      if (bi > 0 && (i === 0 || i === last - 1)) {
        const t = i === 0 ? 0 : n - 1;
        const out = i === 0 ? -SEAM_W : SEAM_W;
        const sm = br.samples[t];
        const ahead = (lat: number): V3 => {
          const p = surf(br, t, lat, -0.02);
          return [p[0] + sm.tx * out, p[1] + sm.slope * out, p[2] + sm.tz * out];
        };
        for (let l = -sm.w / 2; l < sm.w / 2 - 0.01; l += 1) {
          const h = Math.min(sm.w / 2, l + 1);
          const f0 = ahead(l);
          const f1 = ahead(h);
          if (overlap(ctx, bi, f0) < 2 || overlap(ctx, bi, f1) < 2) continue; // ahí no hay asfalto debajo
          if (out < 0) m.quad(f0, surf(br, t, l, raise), surf(br, t, h, raise), f1, road);
          else m.quad(surf(br, t, l, raise), f0, f1, surf(br, t, h, raise), road);
        }
      }
    }
    m.floor = FLOOR.none;
    // Remate del suelo en los bordes de un foso (cara frontal de la rampa y de la plataforma de aterrizaje).
    for (const [h0, h1] of br.holes) {
      for (const sEdge of [h0, h1]) {
        const i = Math.max(0, Math.min(n - 1, Math.round(sEdge / ds)));
        if (i < c0 || i >= c1) continue;
        const w = br.samples[i].w / 2 + SHOULDER + WALL_T;
        const facing = sEdge === h0 ? 1 : -1; // el borde de salida mira hacia adelante; el de llegada, hacia atrás
        const t0 = surf(br, i, -w);
        const t1 = surf(br, i, w);
        const b0: V3 = [t0[0], t0[1] - SKIRT * 2, t0[2]];
        const b1: V3 = [t1[0], t1[1] - SKIRT * 2, t1[2]];
        const uv: [number, number][] = [[0, 0], [2 * w, 0], [2 * w, t1[1] - b1[1]], [0, t0[1] - b0[1]]];
        if (facing > 0) m.wallFace(t0, b0, b1, t1, C.skirt, [uv[0], uv[3], uv[2], uv[1]]);
        else m.wallFace(t0, t1, b1, b0, C.skirt, uv);
      }
    }
    if (m.triangles > 0) group.add(Object.assign(m.build(mat), { name: `road:${br.id}` }));
  }
}

// Islas (separadores) de los empalmes: bloque bajo de piedra entre los dos asfaltos, con punta en la separación.
function buildGores(gores: Gore[], group: THREE.Group, mat: THREE.Material): void {
  const m = new Mesher();
  const H = 0.55;
  for (const g of gores) {
    if (g.kind !== 'gore') continue;
    const p = g.pts;
    for (let k = 0; k + 1 < p.length; k++) {
      const a = p[k];
      const b = p[k + 1];
      const A0: V3 = [a.ax, a.ya + H, a.az];
      const B0: V3 = [a.bx, a.yb + H, a.bz];
      const A1: V3 = [b.ax, b.ya + H, b.az];
      const B1: V3 = [b.bx, b.yb + H, b.bz];
      const col = Math.floor(k / 3) % 2 === 0 ? C.gore : C.bone;
      m.quad(A0, A1, B1, B0, col); // la parte de arriba se ve desde ambos lados
      m.quad(A0, B0, B1, A1, col);
      const down = (v: V3, y: number): V3 => [v[0], y, v[2]];
      // caras laterales, de la altura del asfalto al tope (se dibujan para los dos sentidos)
      for (const [u0, u1, y0, y1] of [[A0, A1, a.ya, b.ya], [B0, B1, a.yb, b.yb]] as [V3, V3, number, number][]) {
        m.quad(u0, u1, down(u1, y1), down(u0, y0), C.wall);
        m.quad(u0, down(u0, y0), down(u1, y1), u1, C.wall);
      }
    }
    // Caras de cierre en los dos extremos: la punta tampoco es un filo (mide hasta 0,6 m) y abierta se veía hueca.
    for (const e of [p[0], p[p.length - 1]]) {
      const A: V3 = [e.ax, e.ya + H, e.az];
      const B: V3 = [e.bx, e.yb + H, e.bz];
      m.quad(A, B, [B[0], e.yb, B[2]], [A[0], e.ya, A[2]], C.wall);
      m.quad(A, [A[0], e.ya, A[2]], [B[0], e.yb, B[2]], B, C.wall);
    }
  }
  if (m.triangles > 0) group.add(Object.assign(m.build(mat), { name: 'gores' }));
}

// Marca sobre el asfalto: rectángulo centrado en (x, z), de largo `len` y ancho `w`, en baldosas de hasta 1 m con cada
// vértice a la altura del asfalto dibujado. Con solo las cuatro esquinas, en una calzada torcida asomaba el asfalto.
type HeightAt = (branch: number, hint: number, x: number, z: number) => number;
function overlay(m: Mesher, height: HeightAt, bi: number, hint: number, x: number, z: number, tx: number, tz: number, len: number, w: number, col: THREE.Color): void {
  const p = (a: number, l: number): V3 => {
    const px = x + tx * a + tz * l;
    const pz = z + tz * a - tx * l;
    return [px, height(bi, hint, px, pz) + branchRaise(bi) + MARK_RAISE, pz];
  };
  const na = Math.ceil(len);
  const nl = Math.ceil(w);
  for (let i = 0; i < na; i++) {
    for (let j = 0; j < nl; j++) {
      const a0 = (i / na - 0.5) * len;
      const a1 = ((i + 1) / na - 0.5) * len;
      const l0 = (j / nl - 0.5) * w;
      const l1 = ((j + 1) / nl - 0.5) * w;
      m.quad(p(a0, l0), p(a1, l0), p(a1, l1), p(a0, l1), col);
    }
  }
}

function buildMarks(track: Track, group: THREE.Group, mat: THREE.Material): void {
  const m = new Mesher();
  m.floor = FLOOR.clean;
  const surface = createRoadSurface('nave', track);
  const point = createRoadPoint();
  const height: HeightAt = (bi, hint, x, z) => {
    surface.at(point, bi, hint, x, z);
    return point.y - point.lift;
  };
  // Pads de turbo: cuadros celestes con franjas blancas, apoyados en la superficie (cada vértice a su altura).
  for (const p of track.pads) {
    const br = track.branches[p.branch];
    const hint = nearestIndex(br, p.x, p.z);
    const cells = Math.max(2, Math.round(p.len / 1.5));
    for (let k = 0; k < cells; k++) {
      const a = -p.len / 2 + ((k + 0.5) * p.len) / cells;
      overlay(m, height, p.branch, hint, p.x + p.tx * a, p.z + p.tz * a, p.tx, p.tz, p.len / cells, p.w, k % 2 === 0 ? C.pad : C.padAlt);
    }
  }
  // Línea de largada: tablero de ajedrez en s = 0.
  const s0 = track.samples[0];
  const width = s0.w;
  const cell = START_CELL;
  const nC = Math.round(width / cell);
  for (let r = 0; r < 2; r++) {
    for (let k = 0; k < nC; k++) {
      const lat = -width / 2 + (k + 0.5) * (width / nC);
      const sx = s0.x + s0.tz * lat + s0.tx * (r * cell);
      const sz = s0.z - s0.tx * lat + s0.tz * (r * cell);
      overlay(m, height, 0, 0, sx, sz, s0.tx, s0.tz, cell, width / nC, (k + r) % 2 === 0 ? C.bone : C.black);
    }
  }
  if (m.triangles > 0) group.add(Object.assign(m.build(mat), { name: 'marks' }));
}

// Pilares bajo los tramos elevados de la rama principal (salvo donde pasa otro tramo por debajo); ahí, vigas de hierro bajo la losa.
function buildPillars(track: Track, terrain: Terrain | undefined, group: THREE.Group, mat: THREE.Material): void {
  const br = track.branches[0];
  const m = new Mesher();
  const ds = track.length / br.samples.length;
  for (let s = 0; s < track.length; s += PILLAR_STEP) {
    const sm = br.samples[Math.round(s / ds) % br.samples.length];
    if (sm.y < MIN_PILLAR_Y) continue;
    let blocked = false;
    for (const o of br.samples) {
      if (o.y > sm.y - 3 || Math.abs(o.s - sm.s) < 40) continue;
      if (Math.hypot(o.x - sm.x, o.z - sm.z) < o.w / 2 + SHOULDER + PILLAR_HALF + 1) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    const y1 = sm.y - SKIRT;
    const y0 = terrain ? Math.min(terrain.heightAt(sm.x, sm.z) - 0.5, y1 - 1) : FLOOR_Y;
    const x0 = sm.x - PILLAR_HALF;
    const x1 = sm.x + PILLAR_HALF;
    const z0 = sm.z - PILLAR_HALF;
    const z1 = sm.z + PILLAR_HALF;
    // Cuatro caras hacia afuera.
    m.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], C.pillar);
    m.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], C.pillar);
    m.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], C.pillar);
    m.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], C.pillar);
  }
  // Vigas bajo la losa donde otro tramo pasa por debajo (el cruce elevado sobre la recta de largada): largueros continuos
  // pegados a la cara de abajo, de muestra en muestra, y travesaños entre ellos, con el peralte y la pendiente de la losa.
  const STEP = 2;
  const under = (i: number): boolean => {
    const sm = br.samples[i % br.samples.length];
    if (sm.y < 2) return false;
    for (let k = 0; k < br.samples.length; k += 2) {
      const o = br.samples[k];
      if (o.y > sm.y - 3 || Math.abs(o.s - sm.s) < 40) continue;
      if (Math.hypot(o.x - sm.x, o.z - sm.z) < o.w / 2 + SHOULDER + 8) return true;
    }
    return false;
  };
  // Barra bajo la losa entre dos secciones (cada una: borde izquierdo y derecho del tope), de alto h.
  const bar = (l0: V3, r0: V3, l1: V3, r1: V3, h: number): void => {
    const d = (p: V3): V3 => lift(p, -h);
    m.quad(d(l0), d(l1), d(r1), d(r0), C.iron); // abajo
    m.quad(l0, l1, d(l1), d(l0), C.iron);
    m.quad(r1, r0, d(r0), d(r1), C.iron);
    m.quad(r0, l0, d(l0), d(r0), C.iron);
    m.quad(l1, r1, d(r1), d(l1), C.iron);
  };
  for (let i = 0; i + STEP < br.samples.length; i += STEP) {
    if (!under(i)) continue;
    const half = br.samples[i].w / 2 + SHOULDER;
    const top = -SKIRT + 0.05;
    if (under(i + STEP)) {
      for (const lat of [-half + 0.8, half - 0.8, 0]) bar(surf(br, i, lat + 0.28, top), surf(br, i, lat - 0.28, top), surf(br, i + STEP, lat + 0.28, top), surf(br, i + STEP, lat - 0.28, top), 0.55);
    }
    if (i % 8 === 0) {
      const { tx, tz } = br.samples[i];
      const at = (lat: number, along: number): V3 => {
        const p = surf(br, i, lat, top);
        return [p[0] + tx * along, p[1], p[2] + tz * along];
      };
      bar(at(half, -0.25), at(-half, -0.25), at(half, 0.25), at(-half, 0.25), 0.4);
    }
  }
  if (m.triangles > 0) group.add(Object.assign(m.build(mat), { name: 'pillars' }));
}

// `palette`: colores del Mundo; lo que falta sale de los de Nave Quemada.
export function createRoadMesh(track: Track, terrain?: Terrain, palette: RoadPalette = {}, drawInner = false): THREE.Group {
  innerWalls = drawInner;
  C = { ...NAVE_ROAD };
  for (const [k, hex] of Object.entries(palette)) C[k as keyof typeof NAVE_ROAD] = new THREE.Color(hex);
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const index = buildRoadIndex(track);
  const ctx: RoadCtx = { ...index, terrain, coords: createFloorCoords(index), edges: track.edges };
  const plans = track.branches.map((br, bi) => planBranch(br, bi, ctx));
  closeGores(track, plans, ctx, group, mat);
  track.branches.forEach((br, bi) => buildBranch(br, bi, ctx, plans[bi], group, mat));
  buildMouthWalls(track, plans, group, mat);
  buildGores(track.gores, group, mat);
  buildMarks(track, group, mat);
  buildPillars(track, terrain, group, mat);
  // Suelo lejano: el fondo del foso y de la cripta.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: C.floor, roughness: 1 }),
  );
  floor.position.y = FLOOR_Y;
  floor.name = 'floor';
  group.add(floor);
  group.userData.procedural = true;
  return group;
}
