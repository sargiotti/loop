import * as THREE from 'three';
import { SHOULDER_W, WALL_T } from '../sim/track';
import type { Branch, Gore, Track } from '../sim/track';
import type { Terrain } from './terrain';
import { MARK_RAISE, START_CELL, STRIPE_RAISE, STRIPE_W, branchRaise } from './road-surface';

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

const C = {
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

type V3 = [number, number, number];

// Acumula triángulos con color plano por cara.
class Mesher {
  pos: number[] = [];
  col: number[] = [];
  tri(a: V3, b: V3, c: V3, color: THREE.Color): void {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b);
  }
  // Cuadrilátero a-b-c-d en sentido antihorario visto desde afuera.
  quad(a: V3, b: V3, c: V3, d: V3, color: THREE.Color): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }
  get triangles(): number {
    return this.pos.length / 9;
  }
  build(material: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return new THREE.Mesh(g, material);
  }
}

// Punto de la superficie de la rama en la muestra i, a `lat` m del eje (+ = izquierda), `up` m sobre el suelo.
function surf(br: Branch, i: number, lat: number, up = 0): V3 {
  const sm = br.samples[i];
  return [sm.x + sm.tz * lat, sm.y - lat * Math.tan(sm.bank) + up, sm.z - sm.tx * lat];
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

// Índice espacial de las muestras de todas las ramas, para saber si un punto cae sobre otra rama (empalmes).
interface RoadCtx {
  track: Track;
  terrain?: Terrain;
  cells: Map<string, { sm: Branch['samples'][number]; bi: number }[]>;
}
const CELL = 12;
function buildCtx(track: Track, terrain?: Terrain): RoadCtx {
  const cells: RoadCtx['cells'] = new Map();
  track.branches.forEach((br, bi) => {
    for (const sm of br.samples) {
      const key = `${Math.floor(sm.x / CELL)},${Math.floor(sm.z / CELL)}`;
      (cells.get(key) ?? cells.set(key, []).get(key)!).push({ sm, bi });
    }
  });
  return { track, terrain, cells };
}

// 2 = el punto cae sobre el asfalto de otra rama (a la misma altura); 1 = sobre su banquina o su muro; 0 = libre.
function overlap(ctx: RoadCtx, own: number, p: V3): number {
  let res = 0;
  const cx = Math.floor(p[0] / CELL);
  const cz = Math.floor(p[2] / CELL);
  for (let i = cx - 1; i <= cx + 1; i++) {
    for (let j = cz - 1; j <= cz + 1; j++) {
      for (const { sm, bi } of ctx.cells.get(`${i},${j}`) ?? []) {
        if (bi === own) continue;
        const dx = p[0] - sm.x;
        const dz = p[2] - sm.z;
        const along = dx * sm.tx + dz * sm.tz;
        if (along > 1.2 || along < -1.2) continue;
        const lat = dx * sm.tz - dz * sm.tx;
        if (Math.abs(sm.y - lat * Math.tan(sm.bank) - p[1]) > 2.5) continue;
        const a = Math.abs(lat);
        if (a <= sm.w / 2 + 0.15) return 2;
        if (a <= sm.w / 2 + SHOULDER + WALL_T + 0.3) res = 1;
      }
    }
  }
  return res;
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

function buildBranch(br: Branch, bi: number, ctx: RoadCtx, group: THREE.Group, mat: THREE.Material): void {
  const n = br.samples.length;
  const last = br.closed ? n : n - 1; // tramos i -> i+1
  const ds = br.length / (br.closed ? n : n - 1);
  const raise = branchRaise(bi);
  // Por muestra y lado: cuánto cubre otra rama (borde del asfalto, banquina, muro) y hasta dónde baja el faldón.
  const cover: { edge: number; shoulder: number; wall: number }[][] = [];
  const bottoms: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const sm = br.samples[i];
    const o = sm.w / 2 + SHOULDER;
    const sides = [1, -1].map((side) => ({
      edge: overlap(ctx, bi, surf(br, i, side * sm.w / 2)),
      shoulder: overlap(ctx, bi, surf(br, i, side * (sm.w / 2 + SHOULDER / 2))),
      wall: overlap(ctx, bi, surf(br, i, side * (o + WALL_T / 2))),
    }));
    cover.push(sides);
    // Faldón exterior: hasta el suelo si la caída es corta (muro de contención), normal si es un viaducto.
    const bot = (side: number): number => {
      const t = surf(br, i, side * (o + WALL_T));
      if (!ctx.terrain || roadBelow(ctx, t)) return t[1] - SKIRT; // sobre otra carretera: faldón corto, nunca un muro que la cruce
      const h = ctx.terrain.heightAt(t[0], t[2]) - 0.6;
      const drop = t[1] - h;
      const k = Math.max(0, Math.min(1, (drop - WALL_FULL) / (WALL_NONE - WALL_FULL)));
      const norm = t[1] - SKIRT;
      return Math.min(norm, h) * (1 - k * k * (3 - 2 * k)) + norm * (k * k * (3 - 2 * k));
    };
    bottoms.push([bot(1), bot(-1)]);
  }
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
      const ca = cover[i];
      const cb = cover[j];
      // Asfalto, banquinas y bordes (cuadriláteros hacia arriba: i,k -> j,k -> j,k+1 -> i,k+1).
      const strip = (l0a: number, l0b: number, l1a: number, l1b: number, col: THREE.Color, up = 0): void =>
        m.quad(surf(br, i, l0a, up + raise), surf(br, j, l1a, up + raise), surf(br, j, l1b, up + raise), surf(br, i, l0b, up + raise), col);
      strip(-w0, w0, -w1, w1, asphaltColor(br, a.s));
      const stripe = Math.floor(a.s / STRIPE_LEN) % 2 === 0 ? C.red : C.bone;
      const edgeCol = bi > 0 ? (Math.floor(a.s / STRIPE_LEN) % 2 === 0 ? C.edgeB : C.bone) : stripe; // las rutas B llevan el borde naranja
      // [0] = lado izquierdo (+), [1] = derecho (-)
      // Una ruta B no dibuja su banquina sobre la de la principal (en el borde del empalme las losas no coinciden del todo).
      const keep = bi > 0 ? 1 : 2;
      if (ca[0].shoulder < keep || cb[0].shoulder < keep) strip(w0, o0, w1, o1, C.shoulder);
      if (ca[1].shoulder < keep || cb[1].shoulder < keep) strip(-o0, -w0, -o1, -w1, C.shoulder);
      if (ca[0].edge < 2 && cb[0].edge < 2) strip(w0 - STRIPE_W, w0, w1 - STRIPE_W, w1, edgeCol, STRIPE_RAISE);
      if (ca[1].edge < 2 && cb[1].edge < 2) strip(-w0, -w0 + STRIPE_W, -w1, -w1 + STRIPE_W, edgeCol, STRIPE_RAISE);
      for (const side of [1, -1]) {
        const k = side > 0 ? 0 : 1;
        if (ca[k].wall > 0 || cb[k].wall > 0) continue; // ahí cruza otra rama: sin muro ni faldón (lo cubre la isla)
        // Muro bajo, de la cara interior (a o m del eje) hacia afuera: la pared invisible llega a esa cara.
        const li0 = side * o0;
        const li1 = side * o1;
        const lo0 = side * (o0 + WALL_T);
        const lo1 = side * (o1 + WALL_T);
        const high = a.y > HIGH_Y;
        const wh = WALL_H;
        const ti0 = surf(br, i, li0, wh);
        const ti1 = surf(br, j, li1, wh);
        const to0 = surf(br, i, lo0, wh);
        const to1 = surf(br, j, lo1, wh);
        const bi0 = surf(br, i, li0);
        const bi1 = surf(br, j, li1);
        const bo0 = surf(br, i, lo0);
        const bo1 = surf(br, j, lo1);
        if (side > 0) {
          m.quad(ti0, bi0, bi1, ti1, C.wall); // cara interior (mira a la derecha)
          m.quad(ti0, ti1, to1, to0, C.wallTop);
          m.quad(to0, to1, bo1, bo0, C.wall); // cara exterior (mira a la izquierda)
        } else {
          m.quad(ti0, ti1, bi1, bi0, C.wall);
          m.quad(to0, to1, ti1, ti0, C.wallTop);
          m.quad(to0, bo0, bo1, to1, C.wall);
        }
        // Faldón / muro de contención: del pie del muro hasta el suelo.
        const sb0: V3 = [bo0[0], bottoms[i][k], bo0[2]];
        const sb1: V3 = [bo1[0], bottoms[j][k], bo1[2]];
        if (side > 0) m.quad(bo0, bo1, sb1, sb0, C.skirt);
        else m.quad(bo0, sb0, sb1, bo1, C.skirt);
        // Baranda de hierro en los tramos elevados: postes cada 4 m y pasamanos (dos caras).
        if (high) {
          const r0 = surf(br, i, side * (o0 + WALL_T / 2), RAIL_H);
          const r1 = surf(br, j, side * (o1 + WALL_T / 2), RAIL_H);
          const q0 = surf(br, i, side * (o0 + WALL_T / 2), RAIL_H - 0.22);
          const q1 = surf(br, j, side * (o1 + WALL_T / 2), RAIL_H - 0.22);
          m.quad(q0, q1, r1, r0, C.iron);
          m.quad(q0, r0, r1, q1, C.iron);
          if (i % 4 === 0) {
            const base = surf(br, i, side * (o0 + WALL_T / 2), wh);
            orientedBox(m, base[0], base[1], base[2], a.tx, a.tz, 0.16, 0.16, RAIL_H - wh, C.iron);
          }
        }
      }
    }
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
        if (facing > 0) m.quad(t0, b0, b1, t1, C.skirt);
        else m.quad(t0, t1, b1, b0, C.skirt);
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
    // Cara de cierre en el extremo ancho de la isla.
    const e = p[p.length - 1];
    const A: V3 = [e.ax, e.ya + H, e.az];
    const B: V3 = [e.bx, e.yb + H, e.bz];
    m.quad(A, B, [B[0], e.yb, B[2]], [A[0], e.ya, A[2]], C.wall);
    m.quad(A, [A[0], e.ya, A[2]], [B[0], e.yb, B[2]], B, C.wall);
  }
  if (m.triangles > 0) group.add(Object.assign(m.build(mat), { name: 'gores' }));
}

// Altura de la superficie de la rama a la que pertenece un punto del plano (muestra más cercana a `hint` ± 40).
function surfAt(br: Branch, hint: number, x: number, z: number): number {
  const n = br.samples.length;
  let best = Math.max(0, Math.min(n - 1, hint));
  let bd = Infinity;
  for (let i = Math.max(0, hint - 40); i <= Math.min(n - 1, hint + 40); i++) {
    const d = (br.samples[i].x - x) ** 2 + (br.samples[i].z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  const sm = br.samples[best];
  const dx = x - sm.x;
  const dz = z - sm.z;
  return sm.y + (dx * sm.tx + dz * sm.tz) * sm.slope - (dx * sm.tz - dz * sm.tx) * Math.tan(sm.bank);
}

// Marca sobre el asfalto: rectángulo centrado en (x, z), de largo `len` y ancho `w`; la altura de cada vértice sale de la superficie.
function overlay(m: Mesher, br: Branch, hint: number, x: number, z: number, tx: number, tz: number, len: number, w: number, col: THREE.Color): void {
  const nx = tz;
  const nz = -tx;
  const h = MARK_RAISE;
  const p = (a: number, l: number): V3 => {
    const px = x + tx * a + nx * l;
    const pz = z + tz * a + nz * l;
    return [px, surfAt(br, hint, px, pz) + h, pz];
  };
  m.quad(p(-len / 2, -w / 2), p(len / 2, -w / 2), p(len / 2, w / 2), p(-len / 2, w / 2), col);
}

function nearestIndex(br: Branch, x: number, z: number): number {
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
}

function buildMarks(track: Track, group: THREE.Group, mat: THREE.Material): void {
  const m = new Mesher();
  // Pads de turbo: cuadros celestes con franjas blancas, apoyados en la superficie (cada vértice a su altura).
  for (const p of track.pads) {
    const br = track.branches[p.branch];
    const hint = nearestIndex(br, p.x, p.z);
    const cells = Math.max(2, Math.round(p.len / 1.5));
    for (let k = 0; k < cells; k++) {
      const a = -p.len / 2 + ((k + 0.5) * p.len) / cells;
      overlay(m, br, hint, p.x + p.tx * a, p.z + p.tz * a, p.tx, p.tz, p.len / cells, p.w, k % 2 === 0 ? C.pad : C.padAlt);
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
      overlay(m, track.branches[0], 0, sx, sz, s0.tx, s0.tz, cell, width / nC, (k + r) % 2 === 0 ? C.bone : C.black);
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
  // Vigas bajo la losa donde otro tramo pasa por debajo (el cruce elevado sobre la recta de largada).
  for (let i = 0; i < br.samples.length; i += 2) {
    const sm = br.samples[i];
    if (sm.y < 2) continue;
    let under = false;
    for (let k = 0; k < br.samples.length && !under; k += 2) {
      const o = br.samples[k];
      if (o.y > sm.y - 3 || Math.abs(o.s - sm.s) < 40) continue;
      if (Math.hypot(o.x - sm.x, o.z - sm.z) < o.w / 2 + SHOULDER + 8) under = true;
    }
    if (!under) continue;
    const half = sm.w / 2 + SHOULDER;
    const tb = Math.tan(sm.bank);
    for (const lat of [-half + 0.8, half - 0.8, 0]) {
      const top = sm.y - lat * tb - 0.1; // bajo la losa peraltada
      orientedBox(m, sm.x + sm.tz * lat, top - 1.5 - 0.5, sm.z - sm.tx * lat, sm.tx, sm.tz, 2.2, 0.55, 0.5, C.iron); // largueros
    }
    if (i % 8 === 0) orientedBox(m, sm.x, sm.y - half * Math.abs(tb) - 0.1 - 1.1, sm.z, sm.tx, sm.tz, 0.5, half * 2, 0.45, C.iron); // travesaño, bajo el borde más bajo
  }
  if (m.triangles > 0) group.add(Object.assign(m.build(mat), { name: 'pillars' }));
}

export function createRoadMesh(track: Track, terrain?: Terrain): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const ctx = buildCtx(track, terrain);
  track.branches.forEach((br, bi) => buildBranch(br, bi, ctx, group, mat));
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
