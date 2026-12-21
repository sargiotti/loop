import * as THREE from 'three';
import { SHOULDER_W, WALL_T } from '../sim/track';
import type { Branch, Track, TrackSample } from '../sim/track';

type V3 = [number, number, number];

// Terreno de piedra que sigue a la Pista (B-02d): un plano a GROUND_Y que se hunde donde la carretera baja
// (peraltes, trinchera de la cripta) y en el foso del Rosetón. Es una función de altura compartida por el suelo
// dibujado, los faldones de la carretera y la ubicación de la ambientación.
// Cripta (B-02e): la trinchera sigue por debajo del túnel (sin escalón en el portal, que antes cruzaba la calzada) y
// se abre en el piso de la cripta; el techo es una losa aparte que empieza justo en cada portal, con una fachada
// vertical y un dintel que nunca baja de ROOF_CLEAR sobre la calzada (en el peralte de salida la losa se abomba).

export const GROUND_Y = -1;
const UNDER = 1.2; // m entre la superficie de la carretera y el terreno de abajo
const SLOPE = 0.55; // m que sube el terreno por m que se aleja de la carretera (~29°)
const PIT_Y = -6.5;
const CELL = 20; // lado de la grilla espacial
const CRYPT_FLOOR = -9.4; // piso de la cripta (apenas sobre el suelo lejano de track-mesh, a -9,5)
const CRYPT_HALF = 11; // m del borde del asfalto hasta donde llega el piso plano de la cripta
const PORTAL_TRENCH = 8; // m dentro del túnel con el mismo perfil de trinchera que afuera (sin escalón en el portal)
export const ROOF_CLEAR = 3.4; // m mínimos entre la calzada (y su banquina) y el techo de la cripta

export interface TerrainOpts {
  tunnel?: { from: number; to: number }; // s de la principal cuyo techo es el piso (no se hunde)
  pit?: { branch: number; s0: number; s1: number; half: number }; // foso: tramo de la ruta, semiancho
}

export interface Terrain {
  heightAt(x: number, z: number): number; // superficie de arriba (sobre la cripta, su techo a GROUND_Y)
  groundAt(x: number, z: number): number; // suelo que se pisa (en la cripta, su piso o la trinchera)
  seatAt(x: number, z: number, r: number, cell: number): number; // altura donde se apoya una pieza de radio r: el punto más bajo del suelo dibujado con `mesh(cell)`
  mesh(cell: number, texture: THREE.Texture): { ground: THREE.Mesh; under: THREE.Mesh };
}

// Techo de la cripta sobre la muestra `sm`, a `lat` m del eje: GROUND_Y, o más alto si la calzada peraltada
// (hasta la cara exterior del muro) no dejaría ROOF_CLEAR; baja de a poco fuera del corredor.
export function cryptRoofY(sm: TrackSample, lat: number): number {
  const half = sm.w / 2 + SHOULDER_W + WALL_T;
  const l = Math.max(-half, Math.min(half, lat));
  const need = sm.y - l * Math.tan(sm.bank) + ROOF_CLEAR - Math.max(0, Math.abs(lat) - half) * 0.35;
  return Math.max(GROUND_Y + 0.02, need);
}

interface Entry {
  x: number; y: number; z: number; tx: number; tz: number; tan: number; dc: number; pit: boolean; tunnel: boolean;
}

export const terrainCell = (low: boolean): number => (low ? 6 : 4); // m de la grilla que se dibuja
const SEAT_SINK = 1.2; // m que se puede hundir una pieza para apoyar en el lado bajo

export function createTerrain(track: Track, opts: TerrainOpts = {}): Terrain {
  const cells = new Map<string, Entry[]>();
  const put = (e: Entry): void => {
    const key = `${Math.floor(e.x / CELL)},${Math.floor(e.z / CELL)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(e);
  };
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const tun = opts.tunnel;
  track.branches.forEach((br, bi) => {
    for (const sm of br.samples) {
      minX = Math.min(minX, sm.x); maxX = Math.max(maxX, sm.x);
      minZ = Math.min(minZ, sm.z); maxZ = Math.max(maxZ, sm.z);
      const inTunnel = bi === 0 && tun !== undefined && sm.s >= tun.from && sm.s <= tun.to;
      const inHole = br.holes.some(([a, b]) => sm.s > a && sm.s < b);
      const inPit = opts.pit !== undefined && opts.pit.branch === bi && sm.s >= opts.pit.s0 && sm.s <= opts.pit.s1;
      if (inPit) put({ x: sm.x, y: PIT_Y, z: sm.z, tx: sm.tx, tz: sm.tz, tan: 0, dc: opts.pit!.half, pit: true, tunnel: false });
      if (inHole) continue;
      const trench = { x: sm.x, y: sm.y, z: sm.z, tx: sm.tx, tz: sm.tz, tan: Math.tan(sm.bank), dc: sm.w / 2 + SHOULDER_W + WALL_T + 0.5, pit: false };
      if (!inTunnel) {
        put({ ...trench, tunnel: false });
        continue;
      }
      // Bajo el techo: la trinchera junto a los portales y, más adentro, el piso de la cripta.
      const fromPortal = Math.min(sm.s - (tun as { from: number }).from, (tun as { to: number }).to - sm.s);
      if (fromPortal < PORTAL_TRENCH) put({ ...trench, tunnel: true });
      else put({ x: sm.x, y: CRYPT_FLOOR, z: sm.z, tx: sm.tx, tz: sm.tz, tan: 0, dc: sm.w / 2 + CRYPT_HALF, pit: true, tunnel: true });
    }
  });
  // `under`: también lo que queda bajo el techo de la cripta (el suelo que se dibuja); si no, la superficie de arriba.
  const heightAt = (x: number, z: number, under = false): number => {
    let h = GROUND_Y;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = cx - 2; i <= cx + 2; i++) {
      for (let j = cz - 2; j <= cz + 2; j++) {
        const list = cells.get(`${i},${j}`);
        if (!list) continue;
        for (const e of list) {
          if (e.tunnel && !under) continue;
          const dx = x - e.x;
          const dz = z - e.z;
          const along = dx * e.tx + dz * e.tz;
          if (along > 1.3 || along < -1.3) continue;
          const lat = dx * e.tz - dz * e.tx;
          const a = Math.abs(lat);
          const lim = Math.max(-e.dc, Math.min(e.dc, lat));
          const allowed = (e.pit ? e.y : e.y - lim * e.tan - UNDER) + Math.max(0, a - e.dc) * SLOPE;
          if (allowed < h) h = allowed;
        }
      }
    }
    return h;
  };

  // Suelo dibujado: los triángulos de la grilla (`mesh`), que entre nodos se apartan de `heightAt` hasta ~1 m en las laderas.
  const nodes = new Map<string, number>();
  const node = (i: number, j: number, cell: number): number => {
    const key = `${i},${j},${cell}`;
    let h = nodes.get(key);
    if (h === undefined) {
      h = heightAt(i * cell, j * cell, true);
      nodes.set(key, h);
    }
    return h;
  };
  const drawnAt = (x: number, z: number, cell: number): number => {
    const i = Math.floor(x / cell);
    const j = Math.floor(z / cell);
    const u = x / cell - i;
    const v = z / cell - j;
    const h00 = node(i, j, cell);
    const h11 = node(i + 1, j + 1, cell);
    if (v > u) {
      const h01 = node(i, j + 1, cell);
      return h00 + (h11 - h01) * u + (h01 - h00) * v;
    }
    const h10 = node(i + 1, j, cell);
    return h00 + (h10 - h00) * u + (h11 - h10) * v;
  };
  // Con la grilla gruesa (6 m, calidad baja) el triángulo entre dos nodos asomaba en la banquina de los peraltes hundidos:
  // donde el suelo dibujado queda sobre la calzada o la banquina, sus nodos bajan lo que sobra.
  const settled = new Set<number>();
  const settle = (cell: number): void => {
    if (settled.has(cell)) return;
    settled.add(cell);
    for (const br of track.branches) {
      for (const sm of br.samples) {
        const o = sm.w / 2 + SHOULDER_W;
        for (let k = -8; k <= 8; k++) {
          const lat = (k / 8) * o;
          const x = sm.x + sm.tz * lat;
          const z = sm.z - sm.tx * lat;
          const over = drawnAt(x, z, cell) - (sm.y - lat * Math.tan(sm.bank) - 0.05);
          if (over <= 0) continue;
          const i = Math.floor(x / cell);
          const j = Math.floor(z / cell);
          for (const [a, b] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) nodes.set(`${a},${b},${cell}`, node(a, b, cell) - over);
        }
      }
    }
  };
  const seatAt = (x: number, z: number, r: number, cell: number): number => {
    settle(cell);
    const c = drawnAt(x, z, cell);
    let low = c;
    for (let k = 0; k < 8; k++) low = Math.min(low, drawnAt(x + Math.sin((k * Math.PI) / 4) * r, z + Math.cos((k * Math.PI) / 4) * r, cell));
    return Math.max(low, c - SEAT_SINK);
  };

  const mesh = (cell: number, texture: THREE.Texture): { ground: THREE.Mesh; under: THREE.Mesh } => {
    settle(cell);
    const margin = 36;
    const x0 = Math.floor((minX - margin) / cell) * cell;
    const z0 = Math.floor((minZ - margin) / cell) * cell;
    const nx = Math.ceil((maxX + margin - x0) / cell);
    const nz = Math.ceil((maxZ + margin - z0) / cell);
    const x1 = x0 + nx * cell;
    const z1 = z0 + nz * cell;
    const big = 2400;
    const pos: number[] = [];
    const uv: number[] = [];
    const vert = (x: number, y: number, z: number): void => {
      pos.push(x, y, z);
      uv.push(x, z);
    };
    // Anillo exterior plano (4 rectángulos, mirando hacia arriba).
    const flat = (ax: number, az: number, bx: number, bz: number): void => {
      vert(ax, GROUND_Y, az); vert(ax, GROUND_Y, bz); vert(bx, GROUND_Y, bz);
      vert(ax, GROUND_Y, az); vert(bx, GROUND_Y, bz); vert(bx, GROUND_Y, az);
    };
    flat(-big, -big, big, z0);
    flat(-big, z1, big, big);
    flat(-big, z0, x0, z1);
    flat(x1, z0, big, z1);
    // Grilla de alturas.
    const heights = new Float32Array((nx + 1) * (nz + 1));
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) heights[j * (nx + 1) + i] = node(x0 / cell + i, z0 / cell + j, cell);
    const H = (i: number, j: number): number => heights[j * (nx + 1) + i];
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const xa = x0 + i * cell;
        const za = z0 + j * cell;
        const xb = xa + cell;
        const zb = za + cell;
        const h00 = H(i, j), h10 = H(i + 1, j), h01 = H(i, j + 1), h11 = H(i + 1, j + 1);
        vert(xa, h00, za); vert(xa, h01, zb); vert(xb, h11, zb);
        vert(xa, h00, za); vert(xb, h11, zb); vert(xb, h10, za);
      }
    }
    if (tun) buildCrypt(track.branches[0], tun, pos, uv, (x, z) => heightAt(x, z, true));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: texture, color: 0xd8c4a8, roughness: 1 }));
    ground.receiveShadow = true;
    ground.name = 'terrain';
    const under = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x1a1410, side: THREE.BackSide }));
    under.name = 'terrain-under';
    return { ground, under };
  };
  return { heightAt, groundAt: (x, z) => heightAt(x, z, true), seatAt, mesh };
}

// Techo de la cripta (losa con la forma de cryptRoofY) y la fachada de cada portal: de la losa hasta el terreno a los
// costados y, sobre la calzada, un dintel que baja hasta ROOF_CLEAR sobre ella (con su cara de abajo de 1,5 m).
// Caras de arriba / hacia afuera; el `under` (cara trasera oscura) las ve desde adentro.
function buildCrypt(main: Branch, tun: { from: number; to: number }, pos: number[], uv: number[], under: (x: number, z: number) => number): void {
  const n = main.samples.length;
  const ds = main.length / n;
  const i0 = Math.ceil(tun.from / ds);
  const i1 = Math.floor(tun.to / ds);
  if (i1 <= i0) return;
  let maxW = 0;
  for (let i = i0; i <= i1; i++) maxW = Math.max(maxW, main.samples[i].w);
  const E = maxW / 2 + CRYPT_HALF + (GROUND_Y - CRYPT_FLOOR) / SLOPE + 4;
  const lats: number[] = [];
  for (let l = -E; l < -maxW / 2 - 3; l += 3) lats.push(l);
  for (let l = -maxW / 2 - 3; l <= maxW / 2 + 3; l += 1) lats.push(l);
  for (let l = maxW / 2 + 3 + 3; l <= E; l += 3) lats.push(l);
  const P = (i: number, lat: number, y?: number): V3 => {
    const sm = main.samples[i];
    return [sm.x + sm.tz * lat, y ?? cryptRoofY(sm, lat), sm.z - sm.tx * lat];
  };
  const push = (v: V3, u: number, w: number): void => {
    pos.push(v[0], v[1], v[2]);
    uv.push(u, w);
  };
  // Triángulo con la cara hacia `out` (se invierte si hace falta); uv = (x, z) o, en caras verticales, (lateral, y).
  const tri = (a: V3, b: V3, c: V3, out: V3, vuv?: [number, number][]): void => {
    const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const vs: [V3, number][] = nx * out[0] + ny * out[1] + nz * out[2] >= 0 ? [[a, 0], [b, 1], [c, 2]] : [[a, 0], [c, 2], [b, 1]];
    for (const [v, k] of vs) push(v, vuv ? vuv[k][0] : v[0], vuv ? vuv[k][1] : v[2]);
  };
  const quad = (a: V3, b: V3, c: V3, d: V3, out: V3, vuv?: [number, number][]): void => {
    tri(a, b, c, out, vuv && [vuv[0], vuv[1], vuv[2]]);
    tri(a, c, d, out, vuv && [vuv[0], vuv[2], vuv[3]]);
  };
  const UP: V3 = [0, 1, 0];
  for (let i = i0; i < i1; i++) {
    for (let k = 0; k + 1 < lats.length; k++) quad(P(i, lats[k]), P(i + 1, lats[k]), P(i + 1, lats[k + 1]), P(i, lats[k + 1]), UP);
  }
  for (const [i, dir] of [[i0, -1], [i1, 1]] as [number, number][]) {
    const sm = main.samples[i];
    const out: V3 = [sm.tx * dir, 0, sm.tz * dir];
    const half = sm.w / 2 + SHOULDER_W + WALL_T;
    const bottom = (lat: number): number => {
      if (Math.abs(lat) <= half) return Math.min(cryptRoofY(sm, lat), sm.y - lat * Math.tan(sm.bank) + ROOF_CLEAR);
      const [x, , z] = P(i, lat, 0);
      return Math.min(cryptRoofY(sm, lat), under(x + out[0] * 0.5, z + out[2] * 0.5) - 0.4);
    };
    const fl = [...lats, -half, half].sort((a, b) => a - b);
    for (let k = 0; k + 1 < fl.length; k++) {
      const a = fl[k];
      const b = fl[k + 1];
      if (b - a < 1e-3) continue;
      const ta = P(i, a), tb = P(i, b);
      const ba = P(i, a, bottom(a + 1e-4)), bb = P(i, b, bottom(b - 1e-4));
      quad(ta, tb, bb, ba, out, [[a, ta[1]], [b, tb[1]], [b, bb[1]], [a, ba[1]]]);
      if (a >= -half && b <= half) {
        // Cara de abajo del dintel, 1,5 m hacia adentro del túnel.
        const ia = [ba[0] - out[0] * 1.5, ba[1], ba[2] - out[2] * 1.5] as V3;
        const ib = [bb[0] - out[0] * 1.5, bb[1], bb[2] - out[2] * 1.5] as V3;
        quad(ba, bb, ib, ia, [0, -1, 0]);
      }
    }
  }
}

// Terreno de Nave Quemada (túnel de la cripta y foso del Rosetón salen de los datos de la Pista).
import naveData from '../tracks/nave-quemada.json';
const cache = new WeakMap<Track, Terrain>();
export function getNaveTerrain(track: Track): Terrain {
  let t = cache.get(track);
  if (!t) {
    const d = naveData as unknown as { length: number; tunnels: { from: number; to: number }[] };
    const sc = track.length / d.length;
    const tun = d.tunnels[0];
    const bi = track.branches.findIndex((b) => b.id === 'roseton');
    const hole = bi >= 0 ? track.branches[bi].holes[0] : undefined;
    t = createTerrain(track, {
      tunnel: tun ? { from: tun.from * sc, to: tun.to * sc } : undefined,
      pit: hole ? { branch: bi, s0: hole[0] - 2, s1: hole[1] + 2, half: track.branches[bi].samples[Math.min(track.branches[bi].samples.length - 1, Math.round(hole[0]))].w / 2 + SHOULDER_W + 6 } : undefined,
    });
    cache.set(track, t);
  }
  return t;
}
