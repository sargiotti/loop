// Árboles del cañón: tronco torcido y copa ancha de hojas en tonos de otoño. La copa ocupa lo mismo que en la simulación (ancha y achatada).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { quality } from '../../../render/quality';
import { random } from '../../sim/hole';
import type { Tree } from '../../sim/hole';
import { cell, shared } from '../beach/kit';
import type { Kit } from '../beach/kit';
import { blocks, fill, leafMaterial } from '../beach/plants';

const low = quality.level === 'low';
const PUFFS: readonly (readonly [x: number, y: number, z: number, r: number])[] = [[0, 0.16, 0, 0.56], [0.52, -0.02, 0.14, 0.44], [-0.44, 0.04, 0.36, 0.44], [-0.34, -0.02, -0.46, 0.44], [0.28, 0.02, -0.52, 0.42]];

function crown(): THREE.BufferGeometry {
  const r = random(41);
  const parts: THREE.BufferGeometry[] = [];
  const v = new THREE.Vector3();
  const [d, up, right, top] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
  for (const [px, py, pz, pr] of PUFFS) {
    const cards = low ? 8 : 13;
    for (let i = 0; i < cards; i++) {
      // Tarjetas repartidas en la bola, más arriba que abajo, mirando hacia afuera
      const h = 1 - (i + 0.5) * (1.55 / cards);
      const a = i * 2.39996 + px * 5;
      const flat = Math.sqrt(1 - h * h);
      d.set(Math.cos(a) * flat, h, Math.sin(a) * flat);
      right.crossVectors(Math.abs(d.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : top, d).normalize();
      up.crossVectors(d, right);
      const roll = r() * 6.283;
      const size = pr * (0.92 + 0.24 * r());
      const [u0, v0, du, dv] = cell(i % 2 ? 'copa' : 'copa2');
      const g = new THREE.BufferGeometry();
      const [pos, uv, nor, col, sway]: number[][] = [[], [], [], [], []];
      for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const [ux, uy] = [cx * Math.cos(roll) - cy * Math.sin(roll), cx * Math.sin(roll) + cy * Math.cos(roll)];
        v.set(px, py, pz).addScaledVector(d, pr * 0.52).addScaledVector(right, ux * size).addScaledVector(up, uy * size * 0.92);
        v.y *= 0.78; // achatada
        pos.push(v.x, v.y, v.z);
        uv.push(u0 + (cx * 0.5 + 0.5) * du, v0 + (cy * 0.5 + 0.5) * dv);
        const n = new THREE.Vector3(v.x - px * 0.45, (v.y - py * 0.3 + 0.18) * 1.5, v.z - pz * 0.45).normalize();
        nor.push(n.x, n.y, n.z);
        const shade = 0.72 + 0.34 * Math.max(-0.4, Math.min(1, (v.y + 0.12) * 1.6));
        col.push(shade, shade, shade);
        sway.push(0.05 + 0.03 * Math.hypot(v.x, v.z));
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      parts.push(g);
    }
    // Corazón oscuro: tapa el cielo entre las hojas
    const core = new THREE.IcosahedronGeometry(pr * 0.6, 1).translate(px, py, pz).scale(1, 0.78, 1);
    const [u, w, du, dv] = cell('copa');
    fill(core, 'uv', 2, (_, k) => (k ? w + dv * 0.585 : u + du * 0.36));
    fill(core, 'color', 3, () => 0.6);
    fill(core, 'sway', 1, () => 0.05);
    core.setIndex(Array.from({ length: core.attributes.position.count }, (_, k) => k));
    parts.push(core);
  }
  return mergeGeometries(parts);
}

function trunk(): THREE.BufferGeometry {
  const limb = (pts: [number, number, number][], r0: number, r1: number, seg: number): THREE.BufferGeometry => {
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, 1, low ? 5 : 7);
    // Se afina hacia la punta; el alto se estira después, el ancho no.
    const p = g.attributes.position;
    const path = g.parameters.path as THREE.CatmullRomCurve3;
    const ring = (low ? 5 : 7) + 1;
    const c = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const t = Math.floor(i / ring) / seg;
      path.getPointAt(t, c);
      const r = r0 + (r1 - r0) * t + (r0 > 0.2 ? 0.16 * Math.max(0, 1 - t * 8) : 0);
      const n = new THREE.Vector3().fromBufferAttribute(g.attributes.normal, i);
      p.setXYZ(i, c.x + n.x * r, c.y + n.y * r * 0.1, c.z + n.z * r);
    }
    return g;
  };
  return mergeGeometries([
    limb([[0, 0, 0], [0.2, 0.2, 0.05], [0.16, 0.42, 0.1], [-0.06, 0.62, 0], [0, 0.98, 0]], 0.26, 0.13, low ? 6 : 10),
    limb([[0.02, 0.56, 0.02], [0.7, 0.76, 0.2], [1.3, 0.97, 0.35]], 0.13, 0.06, 4),
    limb([[-0.04, 0.6, 0], [-0.6, 0.78, 0.5], [-1.1, 0.98, 0.9]], 0.12, 0.05, 4),
    limb([[-0.03, 0.64, 0], [-0.4, 0.82, -0.55], [-0.85, 0.97, -1.15]], 0.11, 0.05, 4),
  ]);
}

// Verdes, dorados y corales: el otoño eterno del cañón
const TINTS = [0x9fcf4e, 0xc6d850, 0xf2b63c, 0xf28a3c, 0xee6a4c, 0x86c25a];
const getShapes = (kit: Kit): NonNullable<typeof shapes> =>
  (shapes ??= { trunk: shared(trunk()), crown: shared(crown()), wood: shared(new THREE.MeshLambertMaterial({ color: 0x9a5f4c })), leaf: leafMaterial(kit, { near: [5, 9] }) });
// Matas grandes del fondo del cañón: la misma copa, apoyada en el suelo.
export function shrubs(kit: Kit, list: readonly { x: number; y: number; z: number; r: number; turn: number }[], seed: number): THREE.InstancedMesh[] {
  if (!list.length) return [];
  const r = random(seed + 400);
  const m = new THREE.InstancedMesh(getShapes(kit).crown, getShapes(kit).leaf, list.length);
  const [o, c] = [new THREE.Object3D(), new THREE.Color()];
  list.forEach((s, i) => {
    o.position.set(s.x, s.y, s.z);
    o.rotation.y = s.turn;
    o.scale.set(s.r, s.r * 1.1, s.r);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    m.setColorAt(i, c.set(r() < 0.25 ? TINTS[3] : [0x6fa050, 0x5c9462, 0x8cab50][Math.floor(r() * 3)]).multiplyScalar(0.62)); // allá abajo ya hay sombra
  });
  m.computeBoundingSphere();
  m.name = 'matas del fondo';
  m.userData.noInk = true;
  return [m];
}
let shapes: { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; wood: THREE.MeshLambertMaterial; leaf: THREE.MeshLambertMaterial } | null = null;
export function trees(kit: Kit, list: readonly Tree[], seed: number, autumn = 0.55, tints = { warm: TINTS.slice(2, 5), cool: [TINTS[0], TINTS[1], TINTS[5]] }): THREE.InstancedMesh[] {
  const s = getShapes(kit);
  const c = new THREE.Color();
  return blocks(list).flatMap((group, b) => {
    const r = random(seed + b);
    const [a, d] = [new THREE.InstancedMesh(s.trunk, s.wood, group.length), new THREE.InstancedMesh(s.crown, s.leaf, group.length)];
    const o = new THREE.Object3D();
    group.forEach((t, i) => {
      const sink = 0.25;
      o.rotation.set(0, t.turn, 0);
      o.position.set(t.x, t.y - sink, t.z);
      o.scale.set(t.r / 2.8, t.h + sink, t.r / 2.8);
      o.updateMatrix();
      a.setMatrixAt(i, o.matrix);
      o.position.y = t.y + t.h;
      o.scale.setScalar(t.r * 1.08);
      o.updateMatrix();
      d.setMatrixAt(i, o.matrix);
      const from = r() < autumn ? tints.warm : tints.cool;
      d.setColorAt(i, c.set(from[Math.floor(r() * from.length)]).multiplyScalar(1.05 + 0.12 * r()));
    });
    [a.name, d.name] = ['troncos', 'copas'];
    a.receiveShadow = true;
    for (const m of [a, d]) {
      m.castShadow = true;
      m.computeBoundingSphere();
    }
    return [a, d];
  });
}
