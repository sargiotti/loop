import * as THREE from 'three';
import { ITEM_KINDS } from '../sim/items';
import { createHeldItem } from './held-items';
import type { RiderAct } from './rider-acts';

// Esqueleto del Personaje (tools/personaje.py): `spine` con `armL/R` -> `foreL/R` -> `handL/R` (centro del puño) y `head`.
// Las manos van fijas al aro del volante: cada cuadro se resuelven hombro y codo (cinemática inversa de dos huesos). En un
// gesto (rider-acts) una de las dos sale del aro y vuelve.

const LEAN = 0.13; // rad que se inclina el torso hacia adentro de la curva
const HEAD_TURN = 0.5; // rad que gira la cabeza hacia la curva con el volante a tope
const HEAD_LEAN = 0.1;
const SWAY = 0.15; // rad de balanceo del que nunca deja de bailar (El Cangrejo)
const SWAY_RATE = (Math.PI * 128) / 60; // un lado por pulso, a 128 por minuto
const ACT_ARM = 0.5; // m: largo de brazo para el que están medidos los gestos
const ACT_ARC = 0.1; // m que la mano se abre hacia afuera de camino al gesto
const ACT_TWIST = 0.55; // rad por m: el torso acompaña a la mano
const ACT_LEAN = 0.07; // rad que se inclina el torso para el otro lado
const GRIP_ANGLE = THREE.MathUtils.degToRad(12); // manos apenas por delante del diámetro del aro

export interface RiderRig {
  pose(steer: number, act?: RiderAct): void; // -1..1, después de girar el volante
}

interface Arm { k: number; hand: THREE.Object3D; items: THREE.Mesh[]; arm: THREE.Object3D; fore: THREE.Object3D; l1: number; l2: number; d1: THREE.Vector3; d2: THREE.Vector3; grip: THREE.Vector3; pole: THREE.Vector3 }

// `lift`: corrimiento del Personaje respecto del volante; `axis`: eje de la columna; `radius`: del aro.
export function createRiderRig(rider: THREE.Object3D, wheel: THREE.Object3D, lift: THREE.Vector3, axis: THREE.Vector3, radius: number, dances = false): RiderRig {
  const node = (n: string): THREE.Object3D => {
    const o = rider.getObjectByName(n);
    if (!o) throw new Error(`Personaje sin hueso ${n}`);
    return o;
  };
  const spine = node('spine');
  const head = node('head');
  const ahead = new THREE.Vector3(0, 0, -1).projectOnPlane(axis).normalize();
  const arms = (['L', 'R'] as const).map((side): Arm => {
    const k = side === 'L' ? -1 : 1;
    const [arm, fore, hand] = [node(`arm${side}`), node(`fore${side}`), node(`hand${side}`)];
    const items = ITEM_KINDS.map(createHeldItem);
    hand.add(...items);
    return {
      k, hand, items, arm, fore, l1: fore.position.length(), l2: hand.position.length(),
      d1: fore.position.clone().normalize(), d2: hand.position.clone().normalize(),
      grip: new THREE.Vector3(k * radius * 0.94 * Math.cos(GRIP_ANGLE), 0, 0).addScaledVector(ahead, radius * 0.94 * Math.sin(GRIP_ANGLE)),
      pole: new THREE.Vector3(k * 0.75, -0.8, 0.25).normalize(), // codos hacia abajo y afuera
    };
  });
  const [to, elbow, bend, dir, reach] = [0, 1, 2, 3, 4].map(() => new THREE.Vector3());
  const [inv, q] = [new THREE.Quaternion(), new THREE.Quaternion()];
  const upright = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.25, 0.35, 0.15)); // el Ítem, de cara a la cámara
  return {
    pose(steer, act): void {
      const w = act?.w ?? 0;
      const sway = dances ? Math.sin((performance.now() / 1000) * SWAY_RATE) * SWAY : 0;
      const twist = act ? -act.side * act.hand[2] * ACT_TWIST * w : 0;
      const lean = act ? act.side * ACT_LEAN * w : 0;
      const look = act?.look ?? 0;
      spine.rotation.set(0, -steer * 0.06 + twist, -steer * LEAN + sway + lean);
      head.rotation.set(0, -steer * HEAD_TURN * (1 - w) + (look - twist) * w, -steer * HEAD_LEAN + sway * 0.7 - lean);
      inv.copy(spine.quaternion).invert();
      for (const a of arms) {
        // Punto del aro, llevado al espacio del torso y medido desde el hombro.
        to.copy(a.grip).applyQuaternion(wheel.quaternion).add(wheel.position).sub(lift).sub(spine.position).applyQuaternion(inv).sub(a.arm.position);
        const mine = act !== undefined && w > 0 && act.side === a.k;
        if (mine) {
          const arc = Math.sin(Math.PI * w) * ACT_ARC;
          reach.fromArray(act.hand).multiplyScalar((a.l1 + a.l2) / ACT_ARM);
          to.lerp(reach, w);
          to.x += a.k * arc;
          to.y += arc * 0.5;
        }
        const d = THREE.MathUtils.clamp(to.length(), Math.abs(a.l1 - a.l2) + 0.01, (a.l1 + a.l2) * 0.985);
        to.normalize();
        const along = (a.l1 * a.l1 - a.l2 * a.l2 + d * d) / (2 * d);
        bend.copy(a.pole).projectOnPlane(to).normalize();
        elbow.copy(to).multiplyScalar(along).addScaledVector(bend, Math.sqrt(Math.max(0, a.l1 * a.l1 - along * along)));
        a.arm.quaternion.setFromUnitVectors(a.d1, dir.copy(elbow).normalize());
        dir.copy(to).multiplyScalar(d).sub(elbow).normalize();
        q.setFromUnitVectors(a.d2, dir);
        a.fore.quaternion.copy(a.arm.quaternion).invert().multiply(q);
        a.items.forEach((m, i) => {
          m.visible = mine && act.item === ITEM_KINDS[i] && w > 0.25;
          if (!m.visible) return;
          // Parado aunque el antebrazo gire, un poco más allá del puño, y aparece mientras sube la mano.
          m.quaternion.copy(q).invert().multiply(inv).multiply(upright);
          m.position.copy(a.d2).multiplyScalar(0.05).addScaledVector(dir.set(0, 1, 0).applyQuaternion(inv).applyQuaternion(q.invert()), 0.1);
          m.scale.setScalar(1.25 * THREE.MathUtils.smoothstep(w, 0.25, 0.85));
        });
      }
    },
  };
}
