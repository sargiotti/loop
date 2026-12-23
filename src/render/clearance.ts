import * as THREE from 'three';
import { SHOULDER_W } from '../sim/track';
import type { Branch, Track } from '../sim/track';

// Chequeo de gálibo (B-02e): ninguna malla visible puede entrar al volumen de paso del kart, en ninguna rama.
// Volumen por muestra: |lateral| < ancho/2 + banquina (hasta la cara interior del muro), de CLEAR_LOW a CLEAR_HIGH m
// sobre la superficie peraltada, y ±media muestra a lo largo. Los huecos (saltos) no se revisan: ahí el kart vuela.
// Del lado de una isla de empalme (obstáculo con colisión) el volumen termina en el borde del asfalto.
// Lo usan un test (carretera y terreno, en Node) y la herramienta DEV `?clearance` (escena completa).

export const CLEAR_LOW = 0.15; // m: marcas pintadas y pads (0,05) y la otra rama en los empalmes quedan por debajo
export const CLEAR_HIGH = 3;
const EDGE_EPS = 0.05; // m: la cara interior del muro es el borde del volumen (no lo invade)

export interface ClearanceHit {
  object: string;
  branch: string;
  s: number;
  lat: number;
  y: number; // altura (mundo) del centro del triángulo
  tri: number[]; // vértices del triángulo (mundo, redondeados), para ubicarlo
}

interface Slot { br: number; i: number }
const CELL = 8;

// Triángulo contra caja centrada en el origen con semiejes h (Akenine-Möller, ejes separadores).
function triBox(v0: THREE.Vector3, v1: THREE.Vector3, v2: THREE.Vector3, h: THREE.Vector3): boolean {
  const e = [new THREE.Vector3().subVectors(v1, v0), new THREE.Vector3().subVectors(v2, v1), new THREE.Vector3().subVectors(v0, v2)];
  const vs = [v0, v1, v2];
  const axisTest = (ax: THREE.Vector3): boolean => {
    const p0 = vs[0].dot(ax);
    const p1 = vs[1].dot(ax);
    const p2 = vs[2].dot(ax);
    const r = h.x * Math.abs(ax.x) + h.y * Math.abs(ax.y) + h.z * Math.abs(ax.z);
    return Math.min(p0, p1, p2) > r || Math.max(p0, p1, p2) < -r;
  };
  const units = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  for (const u of units) for (const ed of e) {
    const ax = new THREE.Vector3().crossVectors(u, ed);
    if (ax.lengthSq() > 1e-12 && axisTest(ax)) return false;
  }
  for (const u of units) if (axisTest(u)) return false;
  const n = new THREE.Vector3().crossVectors(e[0], e[1]);
  return !(n.lengthSq() > 1e-12 && axisTest(n));
}

export function createClearanceCheck(track: Track) {
  const cells = new Map<string, Slot[]>();
  track.branches.forEach((br, b) => {
    br.samples.forEach((sm, i) => {
      if (br.holes.some(([a, c]) => sm.s > a - 1 && sm.s < c + 1)) return;
      if (br.samples[i - 1]?.cliff) return; // al pie de un escalón está su propia cara, y el kart pasa por el aire
      const key = `${Math.floor(sm.x / CELL)},${Math.floor(sm.z / CELL)}`;
      (cells.get(key) ?? cells.set(key, []).get(key)!).push({ br: b, i });
    });
  });
  // Islas de empalme (tienen colisión): del lado de la isla, el volumen llega solo al borde del asfalto.
  const islandSide = new Map<string, { l: boolean; r: boolean }>();
  for (const g of track.gores) {
    if (g.kind !== 'gore') continue;
    for (const bi of [0, g.branch]) {
      const br = track.branches[bi];
      for (const p of g.pts) {
        br.samples.forEach((sm, i) => {
          const dx = p.x - sm.x;
          const dz = p.z - sm.z;
          if (Math.abs(dx * sm.tx + dz * sm.tz) > 3) return;
          const lat = dx * sm.tz - dz * sm.tx;
          if (Math.abs(lat) < sm.w / 2 - 0.5 || Math.abs(lat) > sm.w / 2 + SHOULDER_W + p.hw + 1) return;
          const key = `${bi}:${i}`;
          const e = islandSide.get(key) ?? { l: false, r: false };
          if (lat > 0) e.l = true;
          else e.r = true;
          islandSide.set(key, e);
        });
      }
    }
  }
  const ds = (br: Branch): number => br.length / (br.closed ? br.samples.length : br.samples.length - 1);
  const loc = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const half = new THREE.Vector3();
  const center = new THREE.Vector3();
  // Semiancho del volumen: el menor de la muestra y sus vecinas (donde el ancho cambia, el muro va en diagonal).
  const reachOf = (br: Branch, i: number): number => {
    const n = br.samples.length;
    const w = (k: number): number => br.samples[br.closed ? (k + n) % n : Math.max(0, Math.min(n - 1, k))].w;
    return Math.min(w(i - 1), w(i), w(i + 1)) / 2 + SHOULDER_W;
  };

  // Pasa el punto al marco de la muestra: x = lateral, y = altura sobre la superficie peraltada, z = a lo largo.
  const toLocal = (br: Branch, i: number, p: THREE.Vector3, out: THREE.Vector3): void => {
    const sm = br.samples[i];
    const dx = p.x - sm.x;
    const dz = p.z - sm.z;
    const along = dx * sm.tx + dz * sm.tz;
    const lat = dx * sm.tz - dz * sm.tx;
    out.set(lat, p.y - (sm.y + along * sm.slope - lat * Math.tan(sm.bank) + (sm.bowl ?? 0) * (Math.max(-sm.w / 2 - 1.7, Math.min(sm.w / 2 + 1.7, lat)) / (sm.w / 2)) ** 2), along);
  };

  // Triángulo en el mundo: devuelve la primera muestra cuyo volumen invade (o null).
  const testTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): { br: number; i: number; lat: number } | null => {
    const minX = Math.min(a.x, b.x, c.x) - 14, maxX = Math.max(a.x, b.x, c.x) + 14;
    const minZ = Math.min(a.z, b.z, c.z) - 14, maxZ = Math.max(a.z, b.z, c.z) + 14;
    const minY = Math.min(a.y, b.y, c.y), maxY = Math.max(a.y, b.y, c.y);
    const visit = (list: Slot[]): { br: number; i: number; lat: number } | null => {
      for (const { br: bi, i } of list) {
        const br = track.branches[bi];
        const sm = br.samples[i];
        if (sm.x < minX || sm.x > maxX || sm.z < minZ || sm.z > maxZ) continue;
        const reach = reachOf(br, i);
        const tilt = reach * Math.abs(Math.tan(sm.bank)) + 1 + (sm.bowl ?? 0) * 1.5;
        if (minY > sm.y + tilt + CLEAR_HIGH || maxY < sm.y - tilt) continue;
        toLocal(br, i, a, loc[0]);
        toLocal(br, i, b, loc[1]);
        toLocal(br, i, c, loc[2]);
        const isl = islandSide.get(`${bi}:${i}`);
        const left = (isl?.l ? sm.w / 2 : reach) - EDGE_EPS;
        const right = (isl?.r ? sm.w / 2 : reach) - EDGE_EPS;
        center.set((left - right) / 2, (CLEAR_LOW + CLEAR_HIGH) / 2, 0);
        half.set((left + right) / 2, (CLEAR_HIGH - CLEAR_LOW) / 2, ds(br) / 2);
        for (const v of loc) v.sub(center);
        if (triBox(loc[0], loc[1], loc[2], half)) {
          // Lateral del vértice más metido hacia el eje (orientativo: el triángulo puede entrar por una arista).
          const lats = loc.map((v) => v.x + center.x);
          return { br: bi, i, lat: lats.reduce((m, l) => (Math.abs(l) < Math.abs(m) ? l : m)) };
        }
      }
      return null;
    };
    const cx0 = Math.floor(minX / CELL), cx1 = Math.floor(maxX / CELL);
    const cz0 = Math.floor(minZ / CELL), cz1 = Math.floor(maxZ / CELL);
    if ((cx1 - cx0 + 1) * (cz1 - cz0 + 1) > cells.size) {
      for (const list of cells.values()) {
        const r = visit(list);
        if (r) return r;
      }
      return null;
    }
    for (let x = cx0; x <= cx1; x++) for (let z = cz0; z <= cz1; z++) {
      const list = cells.get(`${x},${z}`);
      const r = list ? visit(list) : null;
      if (r) return r;
    }
    return null;
  };

  // ¿La esfera (mundo) pasa cerca de algún volumen? Filtro rápido antes de mirar triángulos.
  const nearSphere = (s: THREE.Sphere): boolean => {
    const r = s.radius + 14;
    const cx0 = Math.floor((s.center.x - r) / CELL), cx1 = Math.floor((s.center.x + r) / CELL);
    const cz0 = Math.floor((s.center.z - r) / CELL), cz1 = Math.floor((s.center.z + r) / CELL);
    const big = (cx1 - cx0 + 1) * (cz1 - cz0 + 1) > cells.size;
    const check = (list: Slot[]): boolean => list.some(({ br, i }) => {
      const sm = track.branches[br].samples[i];
      return Math.hypot(sm.x - s.center.x, sm.z - s.center.z) < s.radius + reachOf(track.branches[br], i) + 1 && s.center.y - s.radius < sm.y + CLEAR_HIGH + 4 && s.center.y + s.radius > sm.y - 4;
    });
    if (big) return [...cells.values()].some(check);
    for (let x = cx0; x <= cx1; x++) for (let z = cz0; z <= cz1; z++) {
      const list = cells.get(`${x},${z}`);
      if (list && check(list)) return true;
    }
    return false;
  };

  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const m = new THREE.Matrix4(), inst = new THREE.Matrix4();
  const sphere = new THREE.Sphere();

  // Revisa las mallas bajo `roots` (las ocultas también: cualquier nivel de detalle puede verse). `skip` excluye
  // objetos (y sus hijos): Cajas de Ítems, karts, cielo, piezas con colisión propia.
  function check(roots: THREE.Object3D[], skip: (o: THREE.Object3D) => boolean = () => false, maxHits = 200): ClearanceHit[] {
    const hits: ClearanceHit[] = [];
    const seen = new Set<string>();
    const visitMesh = (mesh: THREE.Mesh): void => {
      const g = mesh.geometry;
      const pos = g.getAttribute('position');
      if (!pos) return;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const idx = g.index;
      const tris = (idx ? idx.count : pos.count) / 3;
      const n = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1;
      mesh.updateWorldMatrix(true, false);
      for (let k = 0; k < n && hits.length < maxHits; k++) {
        m.copy(mesh.matrixWorld);
        if (n > 1 || (mesh as THREE.InstancedMesh).isInstancedMesh) {
          (mesh as THREE.InstancedMesh).getMatrixAt(k, inst);
          m.multiply(inst);
        }
        sphere.copy(g.boundingSphere as THREE.Sphere).applyMatrix4(m);
        if (!nearSphere(sphere)) continue;
        for (let t = 0; t < tris; t++) {
          a.fromBufferAttribute(pos, idx ? idx.getX(t * 3) : t * 3).applyMatrix4(m);
          b.fromBufferAttribute(pos, idx ? idx.getX(t * 3 + 1) : t * 3 + 1).applyMatrix4(m);
          c.fromBufferAttribute(pos, idx ? idx.getX(t * 3 + 2) : t * 3 + 2).applyMatrix4(m);
          const r = testTri(a, b, c);
          if (!r) continue;
          const br = track.branches[r.br];
          const s = Math.round(br.samples[r.i].s);
          const name = mesh.name || mesh.parent?.name || mesh.type;
          const key = `${name}|${br.id}|${Math.round(s / 4)}`;
          if (!seen.has(key)) {
            seen.add(key);
            hits.push({ object: name, branch: br.id, s, lat: Math.round(r.lat * 10) / 10, y: Math.round(((a.y + b.y + c.y) / 3) * 10) / 10, tri: [a, b, c].flatMap((v) => [v.x, v.y, v.z].map((q) => Math.round(q * 10) / 10)) });
          }
          if (hits.length >= maxHits) break;
        }
      }
    };
    const walk = (o: THREE.Object3D): void => {
      if (skip(o)) return;
      if ((o as THREE.Mesh).isMesh) visitMesh(o as THREE.Mesh);
      for (const ch of o.children) walk(ch);
    };
    for (const r of roots) walk(r);
    return hits;
  }
  return { check };
}
