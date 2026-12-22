import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CharacterId } from '../characters';
import { paintGeometry } from './baked-model';

// Objeto característico de cada Personaje (V-01b), en el espacio del puño: origen en el agarre, +Y para donde sobresale y
// -Z hacia adelante. El Brian, La Nona, El Salaryman y El Cangrejo ya lo llevan encima: viene en su .glb como nodo `prop`
// (tools/objeto.py) y pasa del cuerpo a la mano. El resto lo saca de la manga: se arma acá.
export interface PropHold {
  aim: number; // 0 = siempre parado, 1 = apunta de lleno al rival
  size: number; // en la mano, exagerado para que se lea de lejos
  out?: number; // m que abre más el brazo
  gun?: boolean; // apunta con el frente y no con la punta de arriba
  hangs?: boolean; // cuelga del puño: se hamaca al revés
}
export const PROP_HOLD: Record<CharacterId, PropHold> = {
  brian: { aim: 0.7, size: 2, gun: true }, // pistola encintada
  'miss-turbo': { aim: 0.3, size: 1.1, out: 0.2 }, // plumero, por afuera de las coletas
  nona: { aim: 0.45, size: 1 }, // palo de amasar
  salaryman: { aim: 0, size: 0.8, hangs: true }, // maletín, colgando de la manija
  cangrejo: { aim: 0.4, size: 1.6 }, // botella de agua
  therian: { aim: 0.5, size: 1.25 }, // hueso
  sergio: { aim: 0.3, size: 1.15 }, // bandera a cuadros
  dealer: { aim: 0.25, size: 1.35 }, // encendedor
};

type Part = [THREE.BufferGeometry, number];
const ball = (r: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.IcosahedronGeometry(r, 1).translate(x, y, z);
const MADE: Partial<Record<CharacterId, () => Part[]>> = {
  'miss-turbo': () => [
    [new THREE.CylinderGeometry(0.014, 0.018, 0.2, 6).translate(0, 0.05, 0), 0x3a2430],
    [new THREE.CylinderGeometry(0.03, 0.02, 0.03, 8).translate(0, 0.155, 0), 0xf4c20d],
    ...[0, 1, 2, 3, 4].map((i): Part => [ball(0.062, Math.cos(i * 1.257) * 0.05, 0.215, Math.sin(i * 1.257) * 0.05), i % 2 ? 0xff8fc0 : 0xffc4de]),
    ...[0, 1, 2, 3].map((i): Part => [ball(0.056, Math.cos(i * 1.571 + 0.5) * 0.035, 0.285, Math.sin(i * 1.571 + 0.5) * 0.035), i % 2 ? 0xffc4de : 0xff8fc0]),
    [ball(0.045, 0, 0.345, 0), 0xffe3ef],
  ],
  therian: () => [
    [new THREE.CylinderGeometry(0.026, 0.026, 0.26, 7).translate(0, 0.09, 0), 0xf1e6cc],
    ...[-0.04, 0.22].flatMap((y) => [-1, 1].map((k): Part => [ball(0.043, k * 0.034, y, 0), 0xf7efdc])),
  ],
  sergio: () => {
    const parts: Part[] = [[new THREE.CylinderGeometry(0.013, 0.013, 0.46, 6).translate(0, 0.17, 0), 0xb98a4a]];
    // Paño de 5 x 4 cuadros con una onda fija, hacia afuera del palo.
    const wave = (x: number): number => 0.035 * Math.sin(x * 17);
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 4; j++) {
        const [a, b] = [0.012 + i * 0.056, 0.012 + (i + 1) * 0.056];
        const g = new THREE.BoxGeometry(0.056, 0.056, 0.008).translate((a + b) / 2, 0.372 - j * 0.056, 0);
        const p = g.attributes.position;
        for (let v = 0; v < p.count; v++) p.setZ(v, p.getZ(v) + wave(p.getX(v)));
        g.computeVertexNormals();
        parts.push([g, (i + j) % 2 ? 0xf6f2e8 : 0x1c191a]);
      }
    }
    return parts;
  },
  dealer: () => [
    [new THREE.BoxGeometry(0.075, 0.15, 0.045).translate(0, 0.05, 0), 0x2fb457],
    [new THREE.BoxGeometry(0.077, 0.035, 0.047).translate(0, 0.14, 0), 0xc9ccd2],
    [new THREE.CylinderGeometry(0.018, 0.018, 0.05, 8).rotateX(Math.PI / 2).translate(0.022, 0.168, 0), 0x4a4d55],
    [new THREE.SphereGeometry(0.032, 8, 6).scale(1, 1.9, 1).translate(-0.012, 0.215, 0), 0xff9a1f],
    [new THREE.SphereGeometry(0.018, 8, 6).scale(1, 1.8, 1).translate(-0.012, 0.205, 0.02), 0xfff0a0],
  ],
};

const cache = new Map<CharacterId, THREE.BufferGeometry>();
let material: THREE.MeshToonMaterial | undefined;

// El objeto de `id`, si no lo trae puesto en el modelo.
export function createProp(id: CharacterId): THREE.Mesh | null {
  let geo = cache.get(id);
  if (!geo) {
    const parts = MADE[id]?.();
    if (!parts) return null;
    geo = mergeGeometries(parts.map(([g, hex]) => paintGeometry(g, new THREE.Color(hex))));
    cache.set(id, geo);
  }
  material ??= new THREE.MeshToonMaterial({ vertexColors: true });
  const m = new THREE.Mesh(geo, material);
  m.name = 'prop';
  m.userData.ownLook = true; // el acabado del kart le borraría los colores
  m.castShadow = true;
  m.visible = false;
  return m;
}
