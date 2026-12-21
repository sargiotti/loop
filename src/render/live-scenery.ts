import * as THREE from 'three';
import { quality } from './quality';
import { liveMaterial, loadLive } from './live-model';
import type { LiveKind } from './live-model';

// Escenario vivo de Nave Quemada (B-04): meta, cripta por afuera, estandartes, cuervos, incensarios y engranajes.
// Todo es visual, sin colisión. Cada pieza se reparte en grupos cercanos; cada grupo es un InstancedMesh (un solo dibujo por
// pase). `scenery.ts` decide dónde va cada una.

export const LIVE_PIECES = ['finish_gate', 'crypt_facade', 'crypt_dome', 'crypt_ruin', 'crypt_graves', 'banner', 'censer', 'forge_gear', 'crow'] as const;
export type LivePiece = (typeof LIVE_PIECES)[number];

interface PieceOpts { kind: LiveKind; reach: number; maxD: number; shadow: boolean; span: number }
// reach: radio de la pieza (m) · maxD: hasta dónde se dibuja · span: tamaño de cada grupo.
const OPTS: Record<LivePiece, PieceOpts> = {
  finish_gate: { kind: 'still', reach: 30, maxD: 700, shadow: true, span: 1e6 },
  crypt_facade: { kind: 'still', reach: 24, maxD: 420, shadow: true, span: 1e6 },
  crypt_dome: { kind: 'still', reach: 18, maxD: 500, shadow: false, span: 1e6 },
  crypt_ruin: { kind: 'still', reach: 14, maxD: 160, shadow: false, span: 1e6 },
  crypt_graves: { kind: 'still', reach: 4, maxD: 90, shadow: false, span: 110 },
  banner: { kind: 'banner', reach: 9, maxD: 190, shadow: true, span: 230 },
  censer: { kind: 'censer', reach: 6, maxD: 140, shadow: false, span: 230 },
  forge_gear: { kind: 'gear', reach: 14, maxD: 220, shadow: false, span: 120 },
  crow: { kind: 'crow', reach: 2, maxD: 1e6, shadow: false, span: 1e6 },
};

export type LiveModels = Record<LivePiece, THREE.BufferGeometry | null>;
export async function loadLiveModels(onPiece: () => void): Promise<LiveModels> {
  const geos = await Promise.all(LIVE_PIECES.map((n) => (n === 'crow' && quality.level === 'low' ? Promise.resolve(null) : loadLive(n)).finally(onPiece)));
  return Object.fromEntries(LIVE_PIECES.map((n, i) => [n, geos[i]])) as LiveModels;
}

// ---- cuervos ----------------------------------------------------------------------------------------------

const CROW_SIZE = 1.3;
const SCARE = 26; // m: un kart más cerca que esto los espanta (a 30 m/s, casi un segundo antes de pasar)
const CALM = 48; // m: no vuelven mientras haya un kart más cerca
const AWAY_MIN = 8; // s mínimos en el aire
const TAKEOFF = 1.5; // s del muro a la ronda
const LANDING = 2.6;

interface Crow {
  x: number; y: number; z: number; yaw: number; // dónde se posa
  ox: number; oz: number; // hacia afuera de la Pista
  cx: number; cy: number; cz: number; // centro de su ronda en el aire
  r: number; w: number; a0: number; // radio, velocidad (rad/s, con signo) y ángulo inicial
  delay: number; // s que tarda en asustarse después del primero
  flock: number;
  t: number; // s desde que levantó vuelo; < 0: posado (o por salir)
  k: number; // 0 posado .. 1 en la ronda
}
interface Flock { x: number; z: number; away: boolean; t: number }

export interface LiveScenery {
  has(piece: LivePiece): boolean;
  add(piece: LivePiece, x: number, y: number, z: number, yaw: number, scale?: number | [number, number, number], spin?: [number, number]): void;
  // Bandada posada: [x, y, z, rumbo] de cada cuervo; `ox`, `oz`: hacia dónde escapan (afuera de la Pista).
  flock(perches: [number, number, number, number][], ox: number, oz: number): void;
  build(parent: THREE.Group): void;
  update(dt: number, fx: number, fz: number, karts: readonly { x: number; z: number }[]): void;
  dispose(): void;
}

const smooth = (k: number): number => k * k * (3 - 2 * k);

export function createLiveScenery(models: LiveModels): LiveScenery {
  const clock = { value: 0 };
  const items = new Map<LivePiece, { m: THREE.Matrix4; x: number; z: number; spin: [number, number] }[]>();
  const groups: { mesh: THREE.InstancedMesh; x: number; z: number; r: number; maxD: number }[] = [];
  const mats = new Map<LiveKind, THREE.MeshToonMaterial>();
  const material = (kind: LiveKind): THREE.MeshToonMaterial => mats.get(kind) ?? mats.set(kind, liveMaterial(kind, clock)).get(kind)!;
  const crows: Crow[] = [];
  const flocks: Flock[] = [];
  let crowMesh: THREE.InstancedMesh | null = null;
  let crowFly: THREE.InstancedBufferAttribute | null = null;

  // Punto de la ronda de un cuervo a los `t` s, mezclado con su lugar en el muro.
  const at = (c: Crow, t: number, k: number, out: THREE.Vector3): THREE.Vector3 => {
    const a = c.a0 + c.w * t;
    const e = smooth(k);
    const hop = Math.min(1, k * 10) * 1.3 * (1 - e); // primero se aparta del muro: nunca abre las alas sobre la banquina
    return out.set(
      c.x + c.ox * hop + (c.cx + Math.cos(a) * c.r - c.x) * e,
      c.y + (c.cy + Math.sin(a * 1.7) * 1.4 - c.y) * Math.pow(k, 0.8),
      c.z + c.oz * hop + (c.cz + Math.sin(a) * c.r - c.z) * e,
    );
  };
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'YXZ');
  const size = new THREE.Vector3(CROW_SIZE, CROW_SIZE, CROW_SIZE);
  const m4 = new THREE.Matrix4();
  const poseCrow = (i: number, landing: boolean): void => {
    const c = crows[i];
    at(c, Math.max(0, c.t), c.k, p0);
    if (c.k <= 0) e.set(0, c.yaw, 0);
    else {
      const step = 0.06;
      at(c, Math.max(0, c.t) + step, Math.max(0, Math.min(1, c.k + (landing ? -step / LANDING : step / TAKEOFF))), p1).sub(p0);
      const flat = Math.hypot(p1.x, p1.z);
      // El modelo mira a -Z. Cerca del muro conserva su rumbo de posado: girado, la cola pasaba sobre la banquina.
      const yaw = Math.atan2(-p1.x, -p1.z);
      const back = Math.max(0, 1 - c.k * 6);
      const d = Math.atan2(Math.sin(c.yaw - yaw), Math.cos(c.yaw - yaw));
      e.set(Math.atan2(p1.y, Math.max(0.05, flat)) * 0.6 * (1 - back), yaw + d * back, -Math.sign(c.w) * 0.3 * c.k);
    }
    m4.compose(p0, q.setFromEuler(e), size);
    crowMesh!.setMatrixAt(i, m4);
    crowFly!.setX(i, Math.min(1, c.k * 9));
  };

  return {
    has: (piece) => models[piece] !== null,
    add(piece, x, y, z, yaw, scale = 1, spin = [0, 0]): void {
      if (!models[piece]) return;
      const s = typeof scale === 'number' ? [scale, scale, scale] : scale;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw), new THREE.Vector3(s[0], s[1], s[2]));
      (items.get(piece) ?? items.set(piece, []).get(piece)!).push({ m, x, z, spin });
    },
    flock(perches, ox, oz): void {
      if (!models.crow || !perches.length) return;
      const [x0, , z0] = perches[0];
      const f = flocks.push({ x: x0, z: z0, away: false, t: 0 }) - 1;
      perches.forEach(([x, y, z, yaw], j) => {
        const n = crows.length;
        const v = (k: number): number => (Math.sin(n * 12.9898 + k * 78.233) * 43758.5453) % 1; // variación fija, -1..1
        const r = 7 + Math.abs(v(1)) * 5;
        crows.push({
          x, y, z, yaw, ox, oz,
          cx: x + ox * (15 + v(2) * 3), cy: y + 11 + Math.abs(v(3)) * 5, cz: z + oz * (15 + v(4) * 3),
          r, w: (j % 2 ? -1 : 1) * (9 / r) * (1 + 0.15 * v(5)), a0: Math.atan2(-oz, -ox) + v(6) * 0.9,
          delay: j * 0.09, flock: f, t: -1, k: 0,
        });
        this.add('crow', x, y, z, yaw, CROW_SIZE);
      });
    },
    build(parent): void {
      for (const [piece, list] of items) {
        const o = OPTS[piece];
        const cells = new Map<string, typeof list>();
        for (const it of list) {
          const key = `${Math.floor(it.x / o.span)},${Math.floor(it.z / o.span)}`;
          const cell = o.span >= 1e6 ? 'all' : key;
          (cells.get(cell) ?? cells.set(cell, []).get(cell)!).push(it);
        }
        for (const cell of cells.values()) {
          const geo = models[piece]!.clone(); // copia: al cambiar de Pista se libera y el modelo queda en caché
          if (piece === 'forge_gear') geo.setAttribute('aSpin', new THREE.InstancedBufferAttribute(new Float32Array(cell.flatMap((it) => it.spin)), 2));
          const im = new THREE.InstancedMesh(geo, material(o.kind), cell.length);
          cell.forEach((it, i) => im.setMatrixAt(i, it.m));
          im.computeBoundingSphere();
          im.name = `live-${piece}`;
          im.castShadow = o.shadow && !quality.ownShadowsOnly;
          im.receiveShadow = true;
          if (piece === 'crow') {
            crowMesh = im;
            crowFly = new THREE.InstancedBufferAttribute(new Float32Array(cell.length), 1);
            crowFly.setUsage(THREE.DynamicDrawUsage);
            im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            geo.setAttribute('aFly', crowFly);
            im.frustumCulled = false; // vuelan lejos de donde se posan
          }
          parent.add(im);
          const x = cell.reduce((a, it) => a + it.x, 0) / cell.length;
          const z = cell.reduce((a, it) => a + it.z, 0) / cell.length;
          const r = Math.max(...cell.map((it) => Math.hypot(it.x - x, it.z - z))) + o.reach;
          groups.push({ mesh: im, x, z, r, maxD: o.maxD * (quality.level === 'low' ? 0.7 : 1) });
        }
      }
    },
    update(dt, fx, fz, karts): void {
      clock.value += dt;
      for (const g of groups) g.mesh.visible = Math.hypot(g.x - fx, g.z - fz) - g.r < g.maxD;
      if (!crowMesh || !crowFly) return;
      for (const f of flocks) {
        let near = Infinity;
        for (const k of karts) near = Math.min(near, Math.hypot(k.x - f.x, k.z - f.z));
        f.t += dt;
        if (!f.away && near < SCARE) {
          f.away = true;
          f.t = 0;
        } else if (f.away && f.t > AWAY_MIN && near > CALM) {
          f.away = false;
          f.t = 0;
        }
      }
      let dirty = false;
      for (let i = 0; i < crows.length; i++) {
        const c = crows[i];
        const f = flocks[c.flock];
        const out = f.away && f.t >= c.delay;
        if (!out && c.k <= 0) continue; // posado y quieto
        c.t = c.k <= 0 ? 0 : c.t + dt;
        c.k = Math.max(0, Math.min(1, c.k + (out ? dt / TAKEOFF : -dt / LANDING)));
        poseCrow(i, !out);
        dirty = true;
      }
      if (dirty) {
        crowMesh.instanceMatrix.needsUpdate = true;
        crowFly.needsUpdate = true;
      }
    },
    dispose(): void {
      for (const g of groups) {
        g.mesh.geometry.dispose();
        g.mesh.dispose();
      }
      for (const m of mats.values()) m.dispose();
    },
  };
}
