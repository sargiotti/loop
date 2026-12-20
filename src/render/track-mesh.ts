import * as THREE from 'three';
import { WALL_MARGIN } from '../sim/track';
import type { Branch, Track } from '../sim/track';

// Malla de la carretera de una Pista 3D (formato 2) armada desde las mismas muestras que la simulación:
// asfalto con altura, peralte y ancho; banquinas (hasta la pared invisible), bordes a rayas, muros bajos,
// rampas amarillas y negras, zonas de aterrizaje, pads de turbo y pilares. Bloqueo gris: el arte temático
// llega en B-02c. Caras planas con color por vértice, en chunks de menos de 20 000 triángulos.

const CHUNK_SAMPLES = 500; // muestras por malla (~30 triángulos por muestra: ~15k)
const SHOULDER = WALL_MARGIN; // m de banquina a cada lado
const WALL_H = 0.7;
const WALL_T = 0.5;
const SKIRT = 1;
const STRIPE_W = 0.5;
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

function buildBranch(br: Branch, group: THREE.Group, mat: THREE.Material): void {
  const n = br.samples.length;
  const last = br.closed ? n : n - 1; // tramos i -> i+1
  for (let c0 = 0; c0 < last; c0 += CHUNK_SAMPLES) {
    const m = new Mesher();
    const c1 = Math.min(last, c0 + CHUNK_SAMPLES);
    for (let i = c0; i < c1; i++) {
      const j = (i + 1) % n;
      const a = br.samples[i];
      const b = br.samples[j];
      if (inHole(br, a.s, a.s + (br.length / (br.closed ? n : n - 1)))) continue;
      const w0 = a.w / 2;
      const w1 = b.w / 2;
      const o0 = w0 + SHOULDER;
      const o1 = w1 + SHOULDER;
      // Asfalto, banquinas y bordes (cuadriláteros hacia arriba: i,k -> j,k -> j,k+1 -> i,k+1).
      const strip = (l0a: number, l0b: number, l1a: number, l1b: number, col: THREE.Color, up = 0): void =>
        m.quad(surf(br, i, l0a, up), surf(br, j, l1a, up), surf(br, j, l1b, up), surf(br, i, l0b, up), col);
      strip(-w0, w0, -w1, w1, asphaltColor(br, a.s));
      strip(w0, o0, w1, o1, C.shoulder);
      strip(-o0, -w0, -o1, -w1, C.shoulder);
      const stripe = Math.floor(a.s / STRIPE_LEN) % 2 === 0 ? C.red : C.bone;
      strip(w0 - STRIPE_W, w0, w1 - STRIPE_W, w1, stripe, 0.02);
      strip(-w0, -w0 + STRIPE_W, -w1, -w1 + STRIPE_W, stripe, 0.02);
      // Faldones (espesor de la losa) en los bordes exteriores.
      const sk = (lat0: number, lat1: number, left: boolean): void => {
        const t0 = surf(br, i, lat0);
        const t1 = surf(br, j, lat1);
        const b0: V3 = [t0[0], t0[1] - SKIRT, t0[2]];
        const b1: V3 = [t1[0], t1[1] - SKIRT, t1[2]];
        if (left) m.quad(t0, t1, b1, b0, C.skirt);
        else m.quad(t0, b0, b1, t1, C.skirt);
      };
      sk(o0, o1, true);
      sk(-o0, -o1, false);
      // Muros bajos en el borde exterior (la pared invisible de la simulación).
      for (const side of [1, -1]) {
        const li0 = side * (o0 - WALL_T);
        const li1 = side * (o1 - WALL_T);
        const lo0 = side * o0;
        const lo1 = side * o1;
        const ti0 = surf(br, i, li0, WALL_H);
        const ti1 = surf(br, j, li1, WALL_H);
        const to0 = surf(br, i, lo0, WALL_H);
        const to1 = surf(br, j, lo1, WALL_H);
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
      }
    }
    // Remate del suelo en los bordes de un foso (cara frontal de la rampa y de la plataforma de aterrizaje).
    for (const [h0, h1] of br.holes) {
      for (const sEdge of [h0, h1]) {
        const i = Math.max(0, Math.min(n - 1, Math.round(sEdge / (br.length / (br.closed ? n : n - 1)))));
        if (i < c0 || i >= c1) continue;
        const w = br.samples[i].w / 2 + SHOULDER;
        const facing = sEdge === h0 ? 1 : -1; // el borde de salida mira hacia adelante; el de llegada, hacia atrás
        const t0 = surf(br, i, -w);
        const t1 = surf(br, i, w);
        const b0: V3 = [t0[0], t0[1] - SKIRT * 2, t0[2]];
        const b1: V3 = [t1[0], t1[1] - SKIRT * 2, t1[2]];
        if (facing > 0) m.quad(t0, b0, b1, t1, C.skirt);
        else m.quad(t0, t1, b1, b0, C.skirt);
      }
    }
    if (m.triangles > 0) group.add(m.build(mat));
  }
}

// Marca sobre el asfalto: rectángulo de la muestra i, centrado en `lat`, de largo `len` y ancho `w`.
function overlay(m: Mesher, x: number, y: number, z: number, tx: number, tz: number, len: number, w: number, col: THREE.Color): void {
  const nx = tz;
  const nz = -tx;
  const h = 0.05;
  const p = (a: number, l: number): V3 => [x + tx * a + nx * l, y + h, z + tz * a + nz * l];
  m.quad(p(-len / 2, -w / 2), p(len / 2, -w / 2), p(len / 2, w / 2), p(-len / 2, w / 2), col);
}

function buildMarks(track: Track, group: THREE.Group, mat: THREE.Material): void {
  const m = new Mesher();
  // Pads de turbo: cuadros celestes con franjas blancas.
  for (const p of track.pads) {
    const cells = Math.max(2, Math.round(p.len / 2));
    for (let k = 0; k < cells; k++) {
      const a = -p.len / 2 + ((k + 0.5) * p.len) / cells;
      overlay(m, p.x + p.tx * a, p.y, p.z + p.tz * a, p.tx, p.tz, p.len / cells, p.w, k % 2 === 0 ? C.pad : C.padAlt);
    }
  }
  // Línea de largada: tablero de ajedrez en s = 0.
  const s0 = track.samples[0];
  const width = s0.w;
  const cell = 1.5;
  const nC = Math.round(width / cell);
  for (let r = 0; r < 2; r++) {
    for (let k = 0; k < nC; k++) {
      const lat = -width / 2 + (k + 0.5) * (width / nC);
      const sx = s0.x + s0.tz * lat + s0.tx * (r * cell);
      const sz = s0.z - s0.tx * lat + s0.tz * (r * cell);
      overlay(m, sx, s0.y - lat * Math.tan(s0.bank), sz, s0.tx, s0.tz, cell, width / nC, (k + r) % 2 === 0 ? C.bone : C.black);
    }
  }
  if (m.triangles > 0) group.add(m.build(mat));
}

// Pilares bajo los tramos elevados de la rama principal (salvo donde pasa otro tramo por debajo).
function buildPillars(track: Track, group: THREE.Group, mat: THREE.Material): void {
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
    const y0 = FLOOR_Y;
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
  if (m.triangles > 0) group.add(m.build(mat));
}

export function createRoadMesh(track: Track): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  for (const br of track.branches) buildBranch(br, group, mat);
  buildMarks(track, group, mat);
  buildPillars(track, group, mat);
  // Suelo lejano: el fondo del foso y de la cripta.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: C.floor, roughness: 1 }),
  );
  floor.position.y = FLOOR_Y;
  group.add(floor);
  group.userData.procedural = true;
  return group;
}
