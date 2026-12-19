import * as THREE from 'three';
import { loadModel } from './models';
import { applyKartLook } from './kart-look';

// Kart estándar (A-04): public/models/kart.glb, modelado en Sculta (art/models/kart.sculta).
// 1 u = 1 m, Y arriba, frente en -Z, pivote en el suelo bajo el centro del eje de ruedas.
// Nodos: kart_body, steer_fl/fr (con wheel_fl/fr), wheel_rl/rr, steering_wheel, rider_anchor (con rider).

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

export async function createKartModel(opts: KartOptions = {}): Promise<THREE.Group> {
  template ??= loadModel('kart.glb').then((root) => {
    for (const name of ['steer_fl', 'steer_fr', 'rider_anchor']) {
      hoistPivot(root.getObjectByName(name));
    }
    return root;
  });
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
  applyKartLook(kart, 'toon');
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
