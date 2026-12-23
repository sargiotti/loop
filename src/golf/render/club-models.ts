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

// Cabeza de madera: una esfera estirada con la cara cortada plana. Los polos van de adelante hacia atrás, así el corte y los colores caen justo en
// los bordes de los triángulos: corona azul con una franja, suela amarilla y cara de acero.
function woodHead(): THREE.BufferGeometry {
  const [around, along] = [32, 18];
  const g = new THREE.SphereGeometry(1, around, along).rotateX(-Math.PI / 2).rotateZ(Math.PI);
  const p = g.attributes.position;
  const face = Math.cos((Math.round(along * 0.31) / along) * Math.PI);
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 0.082 + 0.046, p.getY(i) * (p.getY(i) > 0 ? 0.052 : 0.03) + 0.032, Math.max(-face, p.getZ(i)) * 0.1 + 0.046);
  g.computeVertexNormals();
  const flat = g.toNonIndexed();
  const [q, n] = [flat.attributes.position, flat.attributes.normal];
  const front = 0.046 - face * 0.1 + 1e-5;
  const color = new Float32Array(q.count * 3);
  for (let i = 0; i < q.count; i += 3) {
    const cut = [0, 1, 2].every((k) => q.getZ(i + k) < front);
    const [x, y] = [(q.getX(i) + q.getX(i + 1) + q.getX(i + 2)) / 3 - 0.046, (q.getY(i) + q.getY(i + 1) + q.getY(i + 2)) / 3 - 0.032];
    const c = new THREE.Color(cut ? STEEL : y < 0 ? YELLOW : Math.abs(Math.atan2(x / 0.082, y / 0.052)) < (Math.PI * 2) / around ? YELLOW : NAVY);
    for (let k = 0; k < 3; k++) {
      c.toArray(color, (i + k) * 3);
      if (cut) n.setXYZ(i + k, 0, 0, -1);
    }
  }
  flat.deleteAttribute('uv');
  flat.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return flat;
}

// Cabezas, apoyadas en el piso: x hacia la punta, y arriba, z hacia atrás; el cuello del palo llega al origen.
// `k` va de 0 a 1 dentro de cada tipo: las maderas se achican, y en los hierros la hoja crece y se acuesta hasta el de arena.
const HEADS: Record<ClubKind, (k: number) => THREE.BufferGeometry[]> = {
  wood: (k) => {
    const size = 1 - 0.24 * k;
    const lines = [0.02, 0.033, 0.046].map((y) => paint(new THREE.BoxGeometry(0.06, 0.004, 0.003).translate(0.046, y, -0.013), NAVY));
    return [woodHead(), ...lines].map((g) => g.scale(size, size, size));
  },
  iron: (k) => {
    const top = 0.056 + 0.034 * k; // alto de la punta
    const toe = 0.088 + 0.01 * k;
    const s = new THREE.Shape();
    s.moveTo(-0.012, 0.004);
    s.quadraticCurveTo(-0.01, -0.004, 0.004, -0.004);
    s.lineTo(toe - 0.026, -0.006);
    s.quadraticCurveTo(toe, -0.004, toe + 0.004, top * 0.45);
    s.quadraticCurveTo(toe + 0.004, top, toe - 0.018, top);
    s.quadraticCurveTo(toe - 0.034, top, 0.03, 0.044 + 0.01 * k);
    s.quadraticCurveTo(0.008, 0.032, -0.008, 0.036);
    s.closePath();
    const blade = new THREE.ExtrudeGeometry(s, { depth: 0.011, bevelSize: 0.0035, bevelThickness: 0.0035, bevelSegments: 2, curveSegments: 6 });
    const lines = [0, 1, 2, 3].map((i) => paint(new THREE.BoxGeometry(0.048, 0.0034, 0.002).translate(0.042, 0.007 + i * 0.0085, -0.004), NAVY));
    const mark = paint(new THREE.BoxGeometry(0.0075, 0.03 + 0.016 * k, 0.002).translate(toe - 0.012, 0.02 + 0.008 * k, -0.004), YELLOW);
    const back = paint(new THREE.BoxGeometry(0.07, 0.016, 0.01).translate(0.042, 0.008, 0.018), NAVY);
    return [paint(blade, STEEL), ...lines, mark, back].map((g) => g.rotateX(0.3 + 0.36 * k));
  },
  putter: () => {
    const bar = new THREE.Shape();
    bar.moveTo(-0.032, 0.002).lineTo(0.092, 0.002).lineTo(0.092, 0.03).lineTo(-0.032, 0.03).closePath();
    const half = new THREE.CylinderGeometry(0.05, 0.05, 0.022, 20, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 1.15).translate(0.03, 0.013, 0.012);
    return [
      paint(new THREE.ExtrudeGeometry(bar, { depth: 0.016, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 }).translate(0, 0, -0.006), YELLOW),
      paint(half, NAVY),
      paint(new THREE.BoxGeometry(0.008, 0.004, 0.046).translate(0.03, 0.025, 0.036), 0xffffff),
      paint(new THREE.BoxGeometry(0.07, 0.016, 0.002).translate(0.03, 0.016, -0.0105), STEEL),
    ];
  },
};

// `length`: de las manos a la cabeza; `lie`: ángulo del palo con el piso, para que la cabeza apoye plana.
export function clubGeometry(kind: ClubKind, length: number, lie: number, k = kind === 'iron' ? 0.5 : 0): THREE.BufferGeometry {
  const tube = (r0: number, r1: number, from: number, to: number, hex: number): THREE.BufferGeometry =>
    paint(new THREE.CylinderGeometry(r1, r0, to - from, 8).translate(0, (from + to) / 2, 0), hex);
  const [c, s] = [Math.cos(lie), Math.sin(lie)];
  const flat = new THREE.Matrix4().makeBasis(new THREE.Vector3(-s, c, 0), new THREE.Vector3(-c, -s, 0), new THREE.Vector3(0, 0, 1)).setPosition(0, length, 0);
  const g = mergeGeometries([
    tube(0.0165, 0.0135, -0.12, 0.12, 0x2b2b38),
    tube(0.0168, 0.0168, -0.127, -0.115, YELLOW),
    tube(0.0125, 0.01, 0.12, length - 0.05, STEEL),
    tube(0.0135, 0.014, length - 0.06, length + 0.004, 0x2b2b38),
    ...HEADS[kind](k).map((h) => h.applyMatrix4(flat)),
  ]);
  return g;
}
