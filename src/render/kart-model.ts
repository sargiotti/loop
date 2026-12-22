import * as THREE from 'three';
import { loadModel } from './models';
import { applyKartLook } from './kart-look';
import { loadCharacter } from './characters';
import type { CharacterId } from '../characters';
import { createRiderRig } from './rider-rig';
import type { RiderRig } from './rider-rig';
import type { RiderAct } from './rider-acts';

// Kart estándar (A-04): public/models/kart.glb, modelado en Sculta (art/models/kart.sculta).
// 1 u = 1 m, Y arriba, frente en -Z, pivote en el suelo bajo el centro del eje de ruedas.
// Nodos: chassis (kart_body, steering_wheel y rider_anchor, con rider: lo que se mueve sobre la suspensión),
// steer_fl/fr (con wheel_fl/fr) y wheel_rl/rr.

// Color de casco de cada Corredor (índice = slot), 8 fijos.
export const KART_ACCENTS: readonly number[] = [
  0xe63946, 0x2a7de1, 0xf4c20d, 0x2ecc71, 0xff7f11, 0x9b59b6, 0x1abc9c, 0xff69b4,
];

export interface KartOptions {
  accent?: number;
  character?: CharacterId; // sin Personaje, el muñeco gris con casco
}

export interface KartPose {
  steer: number; // -1..1
  wheelSpin: number; // radianes acumulados de rodado
  wheels?: ArrayLike<number>; // m de cada rueda (orden de WHEEL_NAMES) respecto del plano del kart
  act?: RiderAct; // gesto del Personaje
  chassis?: { roll: number; pitch: number; bounce: number; squash: number }; // carrocería sobre las ruedas
}

export const WHEEL_NAMES = ['steer_fl', 'steer_fr', 'wheel_rl', 'wheel_rr'] as const; // nodo que ubica cada rueda
const SPIN_NAMES = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const;
const FLOOR_GAP = 0.015; // m mínimos entre la carrocería y el suelo

const rigs = new WeakMap<THREE.Object3D, RiderRig>();
const MAX_STEER = THREE.MathUtils.degToRad(30);
const MAX_WHEEL_STEER = THREE.MathUtils.degToRad(42); // las manos lo acompañan: más giro cruza los brazos
const WHEEL_SHIFT = new THREE.Vector3(0, 0.05, -0.03); // el volante, a la altura de las manos del Personaje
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
const STEERING_DIAMETER = 0.32;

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

// Respaldo y alerón más bajos: de atrás (la cámara de Carrera) tapaban al Personaje.
const REAR_CUT = { z: 0.12, y: 0.42, keep: 0.3 };
function lowerRear(g: THREE.BufferGeometry): void {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) < REAR_CUT.z || p.getY(i) < REAR_CUT.y) continue;
    p.setY(i, REAR_CUT.y + (p.getY(i) - REAR_CUT.y) * REAR_CUT.keep);
  }
  g.computeBoundingBox();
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
  lowerRear(body.geometry);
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
  sw.position.add(WHEEL_SHIFT);
  sw.geometry = steer.geometry;
  sw.material = steer.material;

  // Chasis: todo menos las ruedas, para inclinarlo y hundirlo sobre la suspensión.
  const chassis = new THREE.Group();
  chassis.name = 'chassis';
  for (const name of ['kart_body', 'rider_anchor', 'steering_wheel']) {
    const node = root.getObjectByName(name);
    if (node) chassis.add(node);
  }
  root.add(chassis);
  root.userData.support = supportPoints(body.geometry); // arreglo común: `clone` copia userData como JSON
  return root;
}

// Altura de un punto del chasis después de roll (Z) y pitch (X).
const tiltedY = (x: number, y: number, z: number, roll: number, pitch: number): number =>
  (x * Math.sin(roll) + y * Math.cos(roll)) * Math.cos(pitch) - z * Math.sin(pitch);

// Puntos de la carrocería que tocan el suelo primero con alguna combinación de roll y pitch: [x, y, z, ...].
function supportPoints(g: THREE.BufferGeometry): number[] {
  const p = g.attributes.position;
  const found = new Set<number>();
  for (let r = -20; r <= 20; r += 2) {
    for (let q = -16; q <= 16; q += 2) {
      let best = 0;
      let low = Infinity;
      for (let i = 0; i < p.count; i++) {
        const y = tiltedY(p.getX(i), p.getY(i), p.getZ(i), THREE.MathUtils.degToRad(r), THREE.MathUtils.degToRad(q));
        if (y < low) {
          low = y;
          best = i;
        }
      }
      found.add(best);
    }
  }
  return [...found].flatMap((i) => [p.getX(i), p.getY(i), p.getZ(i)]);
}

// Altura mínima del chasis para que la carrocería no atraviese el suelo.
function minChassisY(support: number[], roll: number, pitch: number, squash: number): number {
  let low = Infinity;
  for (let i = 0; i < support.length; i += 3) {
    low = Math.min(low, tiltedY(support[i], support[i + 1] * squash, support[i + 2], roll, pitch));
  }
  return FLOOR_GAP - low;
}

export async function createKartModel(opts: KartOptions = {}): Promise<THREE.Group> {
  template ??= buildTemplate().catch((e) => {
    template = undefined; // la próxima carga vuelve a intentar
    throw e;
  });
  const kart = (await template).clone(true);
  kart.name = 'kart';
  if (opts.character) {
    const rider = await loadCharacter(opts.character);
    const anchor = kart.getObjectByName('rider_anchor')!;
    rider.position.set(-anchor.position.x, BODY_LIFT - anchor.position.y, -anchor.position.z); // el modelo ya viene en el espacio del kart
    replaceChildren(anchor, rider);
    rigs.set(kart, createRiderRig(rider, kart.getObjectByName('steering_wheel')!, new THREE.Vector3(0, BODY_LIFT, 0), COLUMN_AXIS, STEERING_DIAMETER / 2, opts.character === 'cangrejo'));
  }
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
  for (let i = 0; i < 4; i++) {
    const w = kart.getObjectByName(SPIN_NAMES[i]);
    if (w) w.rotation.x = -pose.wheelSpin; // frente -Z: rodar hacia adelante
    const hub = pose.wheels && kart.getObjectByName(WHEEL_NAMES[i]);
    if (hub) hub.position.y = WHEEL_RADIUS + pose.wheels![i];
  }
  const c = pose.chassis;
  const chassis = c && kart.getObjectByName('chassis');
  if (chassis) {
    chassis.rotation.set(c.pitch, 0, c.roll);
    chassis.scale.y = c.squash;
    chassis.position.y = Math.max(c.bounce, minChassisY(kart.userData.support, c.roll, c.pitch, c.squash));
  }
  const sw = kart.getObjectByName('steering_wheel');
  if (sw) sw.quaternion.setFromAxisAngle(COLUMN_AXIS, -steer * MAX_WHEEL_STEER);
  rigs.get(kart)?.pose(steer, pose.act);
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
