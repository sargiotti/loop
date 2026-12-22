import * as THREE from 'three';

// Esqueleto del Personaje (tools/personaje.py): `spine` con `armL/R` -> `foreL/R` -> `handL/R` (centro del puño) y `head`.
// Las manos van fijas al aro del volante: cada cuadro se resuelven hombro y codo (cinemática inversa de dos huesos).

const LEAN = 0.13; // rad que se inclina el torso hacia adentro de la curva
const HEAD_TURN = 0.5; // rad que gira la cabeza hacia la curva con el volante a tope
const HEAD_LEAN = 0.1;
const SWAY = 0.15; // rad de balanceo del que nunca deja de bailar (El Cangrejo)
const SWAY_RATE = (Math.PI * 128) / 60; // un lado por pulso, a 128 por minuto
const GRIP_ANGLE = THREE.MathUtils.degToRad(12); // manos apenas por delante del diámetro del aro

export interface RiderRig {
  pose(steer: number): void; // -1..1, después de girar el volante
}

interface Arm { arm: THREE.Object3D; fore: THREE.Object3D; l1: number; l2: number; d1: THREE.Vector3; d2: THREE.Vector3; grip: THREE.Vector3; pole: THREE.Vector3 }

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
    return {
      arm, fore, l1: fore.position.length(), l2: hand.position.length(),
      d1: fore.position.clone().normalize(), d2: hand.position.clone().normalize(),
      grip: new THREE.Vector3(k * radius * 0.94 * Math.cos(GRIP_ANGLE), 0, 0).addScaledVector(ahead, radius * 0.94 * Math.sin(GRIP_ANGLE)),
      pole: new THREE.Vector3(k * 0.75, -0.8, 0.25).normalize(), // codos hacia abajo y afuera
    };
  });
  const [to, elbow, bend, dir] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  const [inv, q] = [new THREE.Quaternion(), new THREE.Quaternion()];
  return {
    pose(steer): void {
      const sway = dances ? Math.sin((performance.now() / 1000) * SWAY_RATE) * SWAY : 0;
      spine.rotation.set(0, -steer * 0.06, -steer * LEAN + sway);
      head.rotation.set(0, -steer * HEAD_TURN, -steer * HEAD_LEAN + sway * 0.7);
      inv.copy(spine.quaternion).invert();
      for (const a of arms) {
        // Punto del aro, llevado al espacio del torso y medido desde el hombro.
        to.copy(a.grip).applyQuaternion(wheel.quaternion).add(wheel.position).sub(lift).sub(spine.position).applyQuaternion(inv).sub(a.arm.position);
        const d = THREE.MathUtils.clamp(to.length(), Math.abs(a.l1 - a.l2) + 0.01, a.l1 + a.l2 - 0.001);
        to.normalize();
        const along = (a.l1 * a.l1 - a.l2 * a.l2 + d * d) / (2 * d);
        bend.copy(a.pole).projectOnPlane(to).normalize();
        elbow.copy(to).multiplyScalar(along).addScaledVector(bend, Math.sqrt(Math.max(0, a.l1 * a.l1 - along * along)));
        a.arm.quaternion.setFromUnitVectors(a.d1, dir.copy(elbow).normalize());
        dir.copy(to).multiplyScalar(d).sub(elbow).normalize();
        q.setFromUnitVectors(a.d2, dir);
        a.fore.quaternion.copy(a.arm.quaternion).invert().multiply(q);
      }
    },
  };
}
