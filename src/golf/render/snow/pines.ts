// Pinos nevados: cuatro faldas dentadas con la nieve encima. Miden lo mismo que el cono con el que choca la pelota.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { random } from '../../sim/hole';
import type { Tree } from '../../sim/hole';
import { shared } from '../beach/kit';
import { blocks } from '../beach/plants';

const low = quality.level === 'low';
let shape: THREE.BufferGeometry | null = null;
let wood: THREE.MeshLambertMaterial | null = null;
function pine(): THREE.BufferGeometry { // alto 1, radio 1: se estiran por separado
  if (shape) return shape;
  const [pos, col]: [number[], number[]] = [[], []];
  const c = new THREE.Color();
  const tri = (a: number[], b: number[], d: number[], hex: number, k = 1): void => {
    pos.push(...a, ...b, ...d);
    c.set(hex).multiplyScalar(k);
    for (let i = 0; i < 3; i++) col.push(c.r, c.g, c.b);
  };
  const quad = (a: number[], b: number[], d: number[], e: number[], hex: number, k = 1): void => (tri(a, b, d, hex, k), tri(a, d, e, hex, k));
  const n = low ? 9 : 12;
  const [GREEN, DEEP, SNOW, SHADE, BARK] = [0x2f8c86, 0x1b5c68, 0xf4f8ff, 0xb4c8f4, 0x6e4a4c];
  const ring = (y: number, r: number, turn: number, wave: (i: number) => [number, number]): number[][] => Array.from({ length: n }, (_, i) => {
    const [dr, dy] = wave(i);
    const a = -((i + turn) / n) * Math.PI * 2;
    return [Math.cos(a) * r * dr, y + dy, Math.sin(a) * r * dr];
  });
  // tronco
  for (let i = 0; i < 6; i++) {
    const [a, b] = [-(i / 6) * 6.2832, -((i + 1) / 6) * 6.2832];
    const p = (t: number, y: number, r: number): number[] => [Math.cos(t) * r, y, Math.sin(t) * r];
    quad(p(a, -0.04, 0.11), p(b, -0.04, 0.11), p(b, 0.2, 0.08), p(a, 0.2, 0.08), BARK);
  }
  const TIERS = [[0.11, 0.44, 1], [0.3, 0.63, 0.78], [0.5, 0.82, 0.56], [0.69, 1, 0.36]] as const; // abajo, arriba, radio
  TIERS.forEach(([y0, y1, r], k) => {
    const turn = k * 0.5 + 0.2;
    const high = y1 - y0;
    const tip = [0, y1, 0];
    const mid = ring(y0 + high * 0.36, r * 0.62, turn, (i) => (i % 2 ? [1.12, -high * 0.09] : [0.9, high * 0.07])); // el borde de la nieve, en picos
    const lip = mid.map(([x, y, z]) => [x * 1.05, y - 0.012, z * 1.05]);
    const hem = ring(y0, r, turn, (i) => (i % 2 ? [1, -0.012] : [0.8, 0.03]));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tri(tip, lip[i], lip[j], SNOW, i % 2 ? 1 : 0.97);
      quad(lip[i], mid[i], mid[j], lip[j], SHADE);
      quad(mid[i], hem[i], hem[j], mid[j], GREEN, i % 2 ? 1.08 : 0.88);
      tri(hem[j], hem[i], [0, y0 + high * 0.2, 0], DEEP); // por debajo, sombra
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return (shape = shared(g));
}

export function pines(list: readonly Tree[], seed: number, far = false): THREE.InstancedMesh[] {
  wood ??= shared(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  return blocks(list).map((group, b) => {
    const r = random(seed + b * 7);
    const m = new THREE.InstancedMesh(pine(), wood!, group.length);
    const [o, c] = [new THREE.Object3D(), new THREE.Color()];
    group.forEach((t, i) => {
      o.position.set(t.x, t.y - 0.15, t.z);
      o.rotation.set(0, t.turn, 0);
      o.scale.set(t.r, t.h + 0.15, t.r);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, c.setRGB(0.9 + 0.14 * r(), 0.94 + 0.1 * r(), 0.98 + 0.06 * r()));
    });
    m.name = far ? 'pinos lejos' : 'pinos';
    m.castShadow = !far;
    m.receiveShadow = !far;
    m.computeBoundingSphere();
    return m;
  });
}
