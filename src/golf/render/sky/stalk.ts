// El tallo gigante: dos troncos verdes que se trenzan y suben hasta perderse, con hojas grandes como toldos.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { quality } from '../../../render/quality';
import { random } from '../../sim/hole';

const low = quality.level === 'low';
export interface Stalk { x: number; z: number; r: number; from: number; to: number }
export const turnAt = (s: Stalk, y: number, k: number): number => (y - s.from) / (s.r * 6.4) + k * Math.PI; // dónde está cada tronco a esa altura
export function stalk(s: Stalk, seed: number): THREE.Mesh {
  const r = random(seed + 3);
  const tall = s.to - s.from;
  const parts: THREE.BufferGeometry[] = [];
  const c = new THREE.Color();
  const paint = (g: THREE.BufferGeometry, f: (i: number) => THREE.Color): THREE.BufferGeometry => {
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < g.attributes.position.count; i++) f(i).toArray(col, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g;
  };
  for (const k of [0, 1]) {
    const line = Array.from({ length: Math.ceil(tall / (s.r * 1.6)) + 1 }, (_, i, all = Math.ceil(tall / (s.r * 1.6))) => {
      const y = s.from + (i / all) * tall;
      const [a, d] = [turnAt(s, y, k), s.r * 0.62 * (1 - (0.35 * i) / all)];
      return new THREE.Vector3(s.x + Math.cos(a) * d, y, s.z + Math.sin(a) * d);
    });
    const [seg, round] = [Math.round(tall / (low ? 9 : 5)), low ? 7 : 11];
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), seg, s.r * (k ? 0.5 : 0.62), round);
    parts.push(paint(g, (i) => {
      const [ring, side] = [Math.floor(i / (round + 1)), i % (round + 1)];
      return c.set(side % 4 === 0 ? 0x3f9a4c : (ring + side) % 7 === 0 ? 0x9ad862 : k ? 0x62b852 : 0x78c85a);
    }));
  }
  // Hojas: un rombo combado con nervadura
  for (let i = 0, n = Math.round(tall / (low ? 26 : 15)); i < n; i++) {
    const y = s.from + ((i + 0.5) / n) * tall * 0.98;
    const a = i * 2.4 + r();
    const size = s.r * (1.7 + r() * 1.5);
    const g = new THREE.PlaneGeometry(1, 1, 4, 5);
    const p = g.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const [u, v] = [p.getX(j) * 2, p.getY(j) + 0.5]; // u: -1..1 de lado a lado, v: 0..1 del tallo a la punta
      const wide = Math.sin(Math.min(1, v * 1.08) ** 0.75 * Math.PI) * 0.42 + 0.02;
      p.setXYZ(j, u * wide * size, (0.34 * v - 0.62 * v * v - 0.10 * u * u) * size, (v * 1.2 + 0.35 * s.r / size) * size);
    }
    g.computeVertexNormals();
    parts.push(paint(g, (j) => c.set(j % 5 === 2 ? 0xc4ee84 : r() < 0.5 ? 0x6cc65a : 0x54b058)).rotateY(a).translate(s.x, y, s.z));
  }
  const m = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  m.castShadow = m.receiveShadow = true;
  m.name = 'tallo';
  return m;
}
