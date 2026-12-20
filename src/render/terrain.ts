import * as THREE from 'three';
import { SHOULDER_W, WALL_T } from '../sim/track';
import type { Track } from '../sim/track';

// Terreno de piedra que sigue a la Pista (B-02d): un plano a GROUND_Y que se hunde donde la carretera baja
// (peraltes, trinchera de la cripta) y en el foso del Rosetón. Es una función de altura compartida por el suelo
// dibujado, los faldones de la carretera y la ubicación de la ambientación.

export const GROUND_Y = -1;
const UNDER = 1.2; // m entre la superficie de la carretera y el terreno de abajo
const SLOPE = 0.55; // m que sube el terreno por m que se aleja de la carretera (~29°)
const PIT_Y = -6.5;
const CELL = 20; // lado de la grilla espacial

export interface TerrainOpts {
  tunnel?: { from: number; to: number }; // s de la principal cuyo techo es el piso (no se hunde)
  pit?: { branch: number; s0: number; s1: number; half: number }; // foso: tramo de la ruta, semiancho
}

export interface Terrain {
  heightAt(x: number, z: number): number;
  mesh(cell: number, texture: THREE.Texture): { ground: THREE.Mesh; under: THREE.Mesh };
}

interface Entry {
  x: number; y: number; z: number; tx: number; tz: number; tan: number; dc: number; pit: boolean;
}

export function createTerrain(track: Track, opts: TerrainOpts = {}): Terrain {
  const cells = new Map<string, Entry[]>();
  const put = (e: Entry): void => {
    const key = `${Math.floor(e.x / CELL)},${Math.floor(e.z / CELL)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(e);
  };
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  track.branches.forEach((br, bi) => {
    for (const sm of br.samples) {
      minX = Math.min(minX, sm.x); maxX = Math.max(maxX, sm.x);
      minZ = Math.min(minZ, sm.z); maxZ = Math.max(maxZ, sm.z);
      const inTunnel = bi === 0 && opts.tunnel !== undefined && sm.s >= opts.tunnel.from && sm.s <= opts.tunnel.to;
      const inHole = br.holes.some(([a, b]) => sm.s > a && sm.s < b);
      const inPit = opts.pit !== undefined && opts.pit.branch === bi && sm.s >= opts.pit.s0 && sm.s <= opts.pit.s1;
      if (inPit) put({ x: sm.x, y: PIT_Y, z: sm.z, tx: sm.tx, tz: sm.tz, tan: 0, dc: opts.pit!.half, pit: true });
      if (inTunnel || inHole) continue;
      put({ x: sm.x, y: sm.y, z: sm.z, tx: sm.tx, tz: sm.tz, tan: Math.tan(sm.bank), dc: sm.w / 2 + SHOULDER_W + WALL_T + 0.5, pit: false });
    }
  });
  const heightAt = (x: number, z: number): number => {
    let h = GROUND_Y;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        const list = cells.get(`${i},${j}`);
        if (!list) continue;
        for (const e of list) {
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

  const mesh = (cell: number, texture: THREE.Texture): { ground: THREE.Mesh; under: THREE.Mesh } => {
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
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) heights[j * (nx + 1) + i] = heightAt(x0 + i * cell, z0 + j * cell);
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
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: texture, color: 0xd8c4a8, roughness: 1 }));
    ground.receiveShadow = true;
    const under = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x1a1410, side: THREE.BackSide }));
    return { ground, under };
  };
  return { heightAt, mesh };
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
