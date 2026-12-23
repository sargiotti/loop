// Cámara del golf: siempre va hacia un encuadre pedido, con retardo suave, y nunca se mete en el suelo.
import * as THREE from 'three';
import type { Hole } from '../sim/hole';

export function createGolfCamera(camera: THREE.PerspectiveCamera) {
  const pos = new THREE.Vector3();
  const look = new THREE.Vector3();
  const wantPos = new THREE.Vector3();
  const wantLook = new THREE.Vector3();
  let cut = true;
  return {
    want(p: readonly [number, number, number], l: readonly [number, number, number]): void {
      wantPos.set(...p);
      wantLook.set(...l);
    },
    cut(): void {
      cut = true;
    },
    update(dt: number, hole: Hole, follow: number, turn: number, fov: number): void {
      const a = cut ? 1 : 1 - Math.exp(-follow * dt);
      const b = cut ? 1 : 1 - Math.exp(-turn * dt);
      pos.lerp(wantPos, a);
      look.lerp(wantLook, b);
      pos.y = Math.max(pos.y, hole.height(pos.x, pos.z) + 0.55, 0.6);
      camera.position.copy(pos);
      camera.lookAt(look);
      const f = cut ? fov : camera.fov + (fov - camera.fov) * (1 - Math.exp(-4 * dt));
      if (Math.abs(f - camera.fov) > 0.01) {
        camera.fov = f;
        camera.updateProjectionMatrix();
      }
      cut = false;
    },
  };
}
