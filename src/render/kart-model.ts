import * as THREE from 'three';
import { loadModel } from './models';
import { applyKartLook } from './kart-look';

// Kart estándar (A-04): public/models/kart.glb, modelado en Sculta (art/models/kart.sculta).
// 1 u = 1 m, Y arriba, frente en -Z, pivote en el suelo bajo el centro del eje de ruedas.
// Nodos: kart_body, steer_fl/fr (con wheel_fl/fr), wheel_rl/rr, steering_wheel, rider_anchor (con rider).

// Color de casco de cada Corredor (índice = slot), 8 fijos.
export const KART_ACCENTS: readonly number[] = [
  0xe63946, 0x2a7de1, 0xf4c20d, 0x2ecc71, 0xff7f11, 0x9b59b6, 0x1abc9c, 0xff69b4,
];

export interface KartOptions {
  accent?: number;
}

export interface KartPose {
  steer: number; // -1..1
  wheelSpin: number; // radianes acumulados de rodado
}

const MAX_STEER = THREE.MathUtils.degToRad(30);
const MAX_WHEEL_STEER = Math.PI / 2;
// Eje de la columna de dirección (~72° sobre la horizontal, inclinada hacia el Corredor).
const COLUMN_AXIS = new THREE.Vector3(0, Math.sin(THREE.MathUtils.degToRad(72)),
  Math.cos(THREE.MathUtils.degToRad(72)));

let template: Promise<THREE.Group> | undefined;

// Sculta ubica el nodo de grupo en el origen y deja el pivote en el hijo: se sube el
// pivote al grupo (steer_*, rider_anchor) para que rote/parente alrededor de su centro.
function hoistPivot(parent: THREE.Object3D | undefined): void {
  const child = parent?.children[0];
  if (!parent || !child) return;
  parent.position.copy(child.position);
  child.position.set(0, 0, 0);
}

// Mallas de 3DAIStudio (art/3daistudio/): una sola malla texturizada por archivo, centrada,
// de tamaño arbitrario. Se normalizan acá y se montan sobre el esqueleto de kart.glb.
const BODY_LENGTH = 2.0;
const BODY_YAW = Math.PI / 2; // kart_body v3 (multi-vista, 4 vistas) trae el frente en +X
// Ejes de la carrocería normalizada, medidos sobre la malla (punta del muñón, a lo largo y lateral).
// Los ejes quedan a 0,15 m: se sube todo lo montado 0,05 m para que las ruedas (r 0,20) apoyen.
const AXLE_Y = 0.15;
const BODY_LIFT = 0.2 - AXLE_Y;
const BODY_GROUND = 0.03 + BODY_LIFT; // borde inferior de la carrocería sobre el suelo
const AXLES = {
  front: { z: -0.365, tipX: 0.645 },
  rear: { z: 0.672, tipX: 0.713 },
};
const STUB_IN_HUB = 0.09; // la punta del muñón queda 9 cm adentro de la cara exterior
const WHEEL_RADIUS = 0.2; // las 4 iguales
const WHEEL_WIDTH = 0.24; // ancho de la goma (la rueda generada viene finita: se estira en el eje)
const STEERING_DIAMETER = 0.3;

function firstMesh(root: THREE.Object3D): THREE.Mesh {
  let found: THREE.Mesh | undefined;
  root.traverse((o) => {
    if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh;
  });
  if (!found) throw new Error('modelo sin malla');
  return found;
}

// Copia la geometría con la rotación horneada, centrada y escalada para que `axis` mida `size`.
function normalized(root: THREE.Object3D, rot: THREE.Euler, axis: 'x' | 'y' | 'z',
  size: number): THREE.Mesh {
  const src = firstMesh(root);
  const g = src.geometry.clone();
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(rot));
  g.computeBoundingBox();
  const box = g.boundingBox!;
  const center = box.getCenter(new THREE.Vector3());
  const dims = box.getSize(new THREE.Vector3());
  const s = size / dims[axis];
  g.translate(-center.x, -center.y, -center.z);
  g.scale(s, s, s);
  g.computeBoundingBox();
  const mesh = new THREE.Mesh(g, src.material);
  return mesh;
}

function replaceChildren(parent: THREE.Object3D, child: THREE.Object3D): void {
  parent.clear();
  parent.add(child);
}

async function buildTemplate(): Promise<THREE.Group> {
  const [root, bodySrc, wheelSrc, steerSrc] = await Promise.all([
    loadModel('kart.glb'), loadModel('kart_body.glb'), loadModel('kart_wheel.glb'),
    loadModel('kart_steering_wheel.glb'),
  ]);
  for (const name of ['steer_fl', 'steer_fr', 'rider_anchor']) {
    hoistPivot(root.getObjectByName(name));
  }

  // Carrocería: largo en Z, frente en -Z, apoyada sobre el suelo.
  const body = normalized(bodySrc, new THREE.Euler(0, BODY_YAW, 0), 'z', BODY_LENGTH);
  body.geometry.translate(0, BODY_GROUND - body.geometry.boundingBox!.min.y, 0);
  body.name = 'body_mesh';
  replaceChildren(root.getObjectByName('kart_body')!, body);

  // Ruedas: el eje viene en Z; la cara exterior (+Z del modelo) mira hacia afuera.
  for (const side of ['fl', 'fr', 'rl', 'rr']) {
    const left = side.endsWith('l');
    const wheel = normalized(wheelSrc, new THREE.Euler(0, left ? -Math.PI / 2 : Math.PI / 2, 0),
      'y', WHEEL_RADIUS * 2);
    const g = wheel.geometry;
    const width = g.boundingBox!.max.x - g.boundingBox!.min.x;
    g.scale(WHEEL_WIDTH / width, 1, 1);
    g.computeBoundingBox();
    wheel.name = `wheel_mesh_${side}`;
    replaceChildren(root.getObjectByName(`wheel_${side}`)!, wheel);
  }
  // Cada rueda centrada en su muñón: las delanteras se mueven por su pivote de giro.
  for (const side of ['fl', 'fr', 'rl', 'rr']) {
    const axle = side.startsWith('f') ? AXLES.front : AXLES.rear;
    const node = root.getObjectByName(side.startsWith('f') ? `steer_${side}` : `wheel_${side}`);
    if (!node) continue;
    const sign = Math.sign(node.position.x) || (side.endsWith('l') ? -1 : 1);
    node.position.set(sign * (axle.tipX + STUB_IN_HUB - WHEEL_WIDTH / 2), WHEEL_RADIUS, axle.z);
  }
  // Lo que va montado en la carrocería sube con ella.
  for (const name of ['rider_anchor', 'steering_wheel']) {
    const node = root.getObjectByName(name);
    if (node) node.position.y += BODY_LIFT;
  }

  // Volante: la cara (+Z del modelo) mira al Corredor, perpendicular a la columna.
  const steer = normalized(steerSrc, new THREE.Euler(-THREE.MathUtils.degToRad(72), 0, 0), 'x',
    STEERING_DIAMETER);
  const sw = root.getObjectByName('steering_wheel') as THREE.Mesh;
  sw.geometry = steer.geometry;
  sw.material = steer.material;
  return root;
}

export async function createKartModel(opts: KartOptions = {}): Promise<THREE.Group> {
  template ??= buildTemplate();
  const kart = (await template).clone(true);
  kart.name = 'kart';
  if (opts.accent !== undefined) {
    kart.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat.name !== 'accent') return;
      const own = mat.clone();
      own.color.setHex(opts.accent!);
      mesh.material = own;
    });
  }
  applyKartLook(kart, opts.accent);
  setKartPose(kart, { steer: 0, wheelSpin: 0 });
  return kart;
}

export function setKartPose(kart: THREE.Object3D, pose: KartPose): void {
  const steer = THREE.MathUtils.clamp(pose.steer, -1, 1);
  for (const side of ['fl', 'fr']) {
    const pivot = kart.getObjectByName(`steer_${side}`);
    if (pivot) pivot.rotation.y = -steer * MAX_STEER;
  }
  for (const name of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
    const w = kart.getObjectByName(name);
    if (w) w.rotation.x = -pose.wheelSpin; // frente -Z: rodar hacia adelante
  }
  const sw = kart.getObjectByName('steering_wheel');
  if (sw) sw.quaternion.setFromAxisAngle(COLUMN_AXIS, -steer * MAX_WHEEL_STEER);
}

export function countTriangles(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry;
    n += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(n);
}
