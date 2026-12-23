// Palos del golf, armados por código. Espacio del palo: +y del puño a la cabeza, origen entre las dos manos, la cara mira a -z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type ClubKind = 'wood' | 'iron' | 'putter';

const paint = (g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
  const out = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  out.deleteAttribute('uv');
  out.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: out.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3));
  return out;
};
const NAVY = 0x23418f;
const YELLOW = 0xf6be1c;
const STEEL = 0xdfe6ea;

// Cabezas, apoyadas en el piso: x hacia la punta, y arriba, z hacia atrás; el cuello del palo llega al origen.
const HEADS: Record<ClubKind, () => THREE.BufferGeometry[]> = {
  wood: () => {
    const dome = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.076, 0.05, 0.07).translate(0.042, 0.018, 0.045);
    const sole = new THREE.CylinderGeometry(1, 0.86, 0.026, 20).scale(0.076, 1, 0.07).translate(0.042, 0.006, 0.045);
    const face = new THREE.BoxGeometry(0.094, 0.05, 0.014).translate(0.042, 0.018, -0.016);
    const mark = new THREE.BoxGeometry(0.012, 0.008, 0.05).translate(0.042, 0.067, 0.03);
    return [paint(dome, NAVY), paint(sole, YELLOW), paint(face, STEEL), paint(mark, YELLOW)];
  },
  iron: () => {
    const s = new THREE.Shape([[-0.012, 0], [0.074, -0.004], [0.094, 0.018], [0.09, 0.068], [0.072, 0.074], [0.0, 0.034], [-0.012, 0.03]].map(([x, y]) => new THREE.Vector2(x, y)));
    const blade = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 }).rotateX(0.5);
    const back = new THREE.BoxGeometry(0.07, 0.016, 0.014).translate(0.042, 0.012, 0.024);
    return [paint(blade, STEEL), paint(back, NAVY)];
  },
  putter: () => [
    paint(new THREE.BoxGeometry(0.128, 0.03, 0.022).translate(0.03, 0.017, 0), YELLOW),
    paint(new THREE.BoxGeometry(0.07, 0.016, 0.05).translate(0.03, 0.011, 0.034), NAVY),
    paint(new THREE.BoxGeometry(0.008, 0.006, 0.05).translate(0.03, 0.022, 0.034), 0xffffff),
  ],
};

// `length`: de las manos a la cabeza; `lie`: ángulo del palo con el piso, para que la cabeza apoye plana.
export function clubGeometry(kind: ClubKind, length: number, lie: number): THREE.BufferGeometry {
  const tube = (r0: number, r1: number, from: number, to: number, hex: number): THREE.BufferGeometry =>
    paint(new THREE.CylinderGeometry(r1, r0, to - from, 8).translate(0, (from + to) / 2, 0), hex);
  const [c, s] = [Math.cos(lie), Math.sin(lie)];
  const flat = new THREE.Matrix4().makeBasis(new THREE.Vector3(-s, c, 0), new THREE.Vector3(-c, -s, 0), new THREE.Vector3(0, 0, 1)).setPosition(0, length, 0);
  const g = mergeGeometries([
    tube(0.0165, 0.0135, -0.12, 0.12, 0x2b2b38),
    tube(0.0168, 0.0168, -0.127, -0.115, YELLOW),
    tube(0.0125, 0.01, 0.12, length - 0.05, STEEL),
    tube(0.0135, 0.014, length - 0.06, length + 0.004, 0x2b2b38),
    ...HEADS[kind]().map((h) => h.applyMatrix4(flat)),
  ]);
  g.computeVertexNormals();
  return g;
}
