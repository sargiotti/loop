import * as THREE from 'three';

const BACK = 6;
const UP = 2.5;
const POS_RATE = 10; // 1/s, suavizado exponencial de posición
const HEADING_RATE = 5; // 1/s, suavizado exponencial de orientación
const FOV_MIN = 60;
const FOV_MAX = 68;

// Cámara de persecución: detrás y arriba del kart, con suavizado y FOV según velocidad.
export function createChaseCamera(camera: THREE.PerspectiveCamera) {
  let heading = 0;
  let initialized = false;
  const pos = new THREE.Vector3();
  const target = new THREE.Vector3();

  return {
    update(x: number, z: number, kartHeading: number, speedRatio: number, dt: number): void {
      if (!initialized) {
        heading = kartHeading;
        initialized = true;
        pos.set(x - Math.sin(heading) * BACK, UP, z - Math.cos(heading) * BACK);
      }
      let d = kartHeading - heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      heading += d * (1 - Math.exp(-HEADING_RATE * dt));

      target.set(x - Math.sin(heading) * BACK, UP, z - Math.cos(heading) * BACK);
      pos.lerp(target, 1 - Math.exp(-POS_RATE * dt));

      camera.position.copy(pos);
      camera.lookAt(x, 1, z);
      const fov = FOV_MIN + (FOV_MAX - FOV_MIN) * Math.min(1, Math.max(0, speedRatio));
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    },
  };
}
