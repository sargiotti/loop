// Maniquí gris (G-01): ocupa el lugar del Corredor para que el Golpe tenga cuerpo. En G-02 lo reemplaza El Brian.
// Diestro: parado a la izquierda de la pelota. Espacio local: mira a +x, la bandera está hacia -z, la pelota en (REACH, 0, 0).
import * as THREE from 'three';

const REACH = 0.82;
const CHEST = 1.28;
const ARM = 0.6;

export function createDummy(scene: THREE.Scene) {
  const root = new THREE.Group();
  scene.add(root);
  const skin = new THREE.MeshLambertMaterial({ color: 0xb4b9ba });
  const dark = new THREE.MeshLambertMaterial({ color: 0x878d90 });
  const steel = new THREE.MeshLambertMaterial({ color: 0x3b4146 });
  const limb = (from: [number, number, number], to: [number, number, number], r: number, mat: THREE.Material, parent: THREE.Object3D): THREE.Mesh => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, a.distanceTo(b), 4, 12), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  limb([0.03, 0.06, -0.21], [-0.02, 0.78, -0.12], 0.075, dark, root);
  limb([0.03, 0.06, 0.21], [-0.02, 0.78, 0.12], 0.075, dark, root);
  for (const z of [-0.21, 0.21]) limb([0.0, 0.05, z], [0.15, 0.05, z], 0.055, steel, root);
  const body = new THREE.Group(); // gira con el Golpe
  body.position.set(-0.03, 0.8, 0);
  root.add(body);
  limb([0, 0.02, 0], [0.14, 0.5, 0], 0.155, skin, body);
  limb([0.14, 0.5, -0.19], [0.14, 0.5, 0.19], 0.085, skin, body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 14), skin);
  head.position.set(0.21, CHEST + 0.36, 0);
  head.castShadow = true;
  root.add(head);
  limb([0.27, CHEST + 0.37, 0], [0.37, CHEST + 0.35, 0], 0.05, dark, root); // visera: para dónde mira

  // Plano del Golpe: `arms` gira en su eje x; -y local va del pecho a la pelota.
  const arms = new THREE.Group();
  arms.position.set(0.12, CHEST, 0);
  const down = new THREE.Vector3(REACH - 0.12, -CHEST, 0);
  const length = down.length();
  const y = down.normalize().negate();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const base = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, zAxis), y, zAxis));
  root.add(arms);
  limb([0, 0.03, -0.19], [0, -ARM, -0.02], 0.05, skin, arms);
  limb([0, 0.03, 0.19], [0, -ARM, 0.02], 0.05, skin, arms);
  const club = new THREE.Group();
  club.position.y = -ARM;
  arms.add(club);
  limb([0, 0.1, 0], [0, -(length - ARM) + 0.05, 0], 0.013, steel, club);
  const headClub = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.055), steel);
  headClub.position.set(-0.03, -(length - ARM) + 0.045, 0.035);
  headClub.castShadow = true;
  club.add(headClub);

  const turn = new THREE.Quaternion();
  const x = new THREE.Vector3(1, 0, 0);
  return {
    root,
    // `s`: 0 = palo en la pelota, 1 = arriba atrás, -1 = final del Golpe. En el putt, péndulo corto.
    pose(ball: { x: number; y: number; z: number }, heading: number, s: number, putt: boolean, time: number): void {
      const reach = REACH + 0.02;
      root.position.set(ball.x - Math.cos(heading) * reach, ball.y - 0.03, ball.z - Math.sin(heading) * reach);
      root.rotation.y = -heading;
      const breathe = Math.sin(time * 1.7) * 0.012 * (1 - Math.min(1, Math.abs(s) * 4));
      const a = putt ? s * 0.42 : s > 0 ? s * 2.15 : s * 2.35;
      arms.quaternion.copy(base).multiply(turn.setFromAxisAngle(x, -a));
      club.rotation.x = putt ? 0 : s > 0 ? -1.55 * s ** 1.4 : 1.5 * Math.max(0, -s - 0.25) ** 1.2;
      body.rotation.y = putt ? -s * 0.08 : s > 0 ? -s * 1.05 : -s * 1.25;
      body.scale.y = 1 + breathe;
      head.rotation.y = putt ? 0 : Math.max(0, -s) * 1.2;
      arms.position.y = CHEST + breathe * 0.5;
    },
  };
}
export type Dummy = ReturnType<typeof createDummy>;
