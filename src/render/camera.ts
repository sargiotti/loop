import * as THREE from 'three';

// Parámetros de la cámara de persecución; el panel de ajuste los edita en vivo.
export const cameraConfig = {
  back: 4, // m detrás del kart
  up: 1.6, // m de altura
  lookHeight: 0.8, // m: altura del punto al que mira
  posRate: 14, // 1/s, suavizado exponencial de posición
  headingRate: 7, // 1/s, suavizado exponencial de orientación
  fovMin: 60,
  fovMax: 68,
  fovBoost: 6, // ° extra durante el Mini-turbo
};
export const defaultCameraConfig = Object.freeze({ ...cameraConfig });

// Cámara de persecución: detrás y arriba del kart, con suavizado y FOV según velocidad.
export function createChaseCamera(camera: THREE.PerspectiveCamera) {
  let heading = 0;
  let initialized = false;
  let boostBlend = 0;
  const pos = new THREE.Vector3();
  const target = new THREE.Vector3();

  return {
    update(x: number, z: number, kartHeading: number, speedRatio: number, boosting: boolean, dt: number): void {
      const c = cameraConfig;
      if (!initialized) {
        heading = kartHeading;
        initialized = true;
        pos.set(x - Math.sin(heading) * c.back, c.up, z - Math.cos(heading) * c.back);
      }
      let d = kartHeading - heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      heading += d * (1 - Math.exp(-c.headingRate * dt));

      target.set(x - Math.sin(heading) * c.back, c.up, z - Math.cos(heading) * c.back);
      pos.lerp(target, 1 - Math.exp(-c.posRate * dt));

      camera.position.copy(pos);
      camera.lookAt(x, c.lookHeight, z);
      boostBlend += ((boosting ? 1 : 0) - boostBlend) * (1 - Math.exp(-8 * dt));
      const fov = c.fovMin + (c.fovMax - c.fovMin) * Math.min(1, Math.max(0, speedRatio)) + c.fovBoost * boostBlend;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    },
  };
}
