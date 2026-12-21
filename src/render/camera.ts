import * as THREE from 'three';

// Parámetros de la cámara de persecución; el panel de ajuste los edita en vivo.
export const cameraConfig = {
  back: 3.5, // m detrás del kart (parado)
  backAtMax: 1.2, // m extra detrás a velocidad máxima
  up: 1.3, // m de altura
  lookHeight: 0.7, // m: altura del punto al que mira
  posStiffness: 80, // 1/s², rigidez del resorte de posición
  posDamping: 16, // 1/s, amortiguación del resorte de posición
  headingRate: 7, // 1/s, suavizado exponencial de orientación
  headingRateDrift: 3.5, // 1/s, ídem en Derrape (se ve el costado del kart)
  fovMin: 60,
  fovMax: 68,
  fovBoost: 6, // ° extra durante el Mini-turbo
  camRoll: 2, // ° de roll de cámara hacia la curva
  shake: 1, // multiplicador de sacudida por choque y vibración fuera de la Pista
  heightRate: 14, // 1/s, suavizado de la altura (cerros, rampas y saltos)
  floorClearance: 0.8, // m mínimos entre la cámara y la carretera que tiene debajo
  landDip: 0.02, // m que baja la cámara por m/s de impact al aterrizar
};
export const defaultCameraConfig = Object.freeze({ ...cameraConfig });

const DIP_RATE = 16; // 1/s: el golpe llega al fondo en ~0,06 s y vuelve en ~0,3 s (crítico, sin rebote)
const DIP_MAX = 0.3; // m

export interface ChaseInput {
  x: number;
  z: number;
  heading: number;
  vx: number; // m/s, velocidad del kart en el mundo
  vz: number;
  speedRatio: number;
  boosting: boolean;
  drifting: boolean;
  yawRate: number; // rad/s (+ = izquierda)
  impact: number; // m/s
  offTrack: boolean;
  y?: number; // altura del kart (Pistas 3D)
}

// Cámara de persecución elástica: resorte de posición (con la velocidad del kart como referencia,
// así solo se atrasa al acelerar o doblar), orientación suavizada y FOV según velocidad.
// `floor(x, z)`: altura de la carretera bajo un punto (para que la cámara no atraviese puentes ni cerros).
export function createChaseCamera(camera: THREE.PerspectiveCamera, floor?: (x: number, z: number) => number) {
  let heading = 0;
  let camY = 0;
  let initialized = false;
  let boostBlend = 0;
  let rollBlend = 0;
  let t = 0;
  let dip = 0; // m hacia abajo por el aterrizaje
  let dipV = 0;
  const pos = new THREE.Vector3();
  const vel = new THREE.Vector3();

  return {
    // `land`: impact (m/s) si el kart aterriza en este frame.
    update(f: ChaseInput, dt: number, land = 0): void {
      const c = cameraConfig;
      const back = c.back + c.backAtMax * Math.min(1, Math.max(0, f.speedRatio));
      const ky = f.y ?? 0;
      if (!initialized) {
        heading = f.heading;
        camY = ky;
        initialized = true;
        pos.set(f.x - Math.sin(heading) * back, c.up, f.z - Math.cos(heading) * back);
      }
      const hRate = f.drifting ? c.headingRateDrift : c.headingRate;
      let d = f.heading - heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      heading += d * (1 - Math.exp(-hRate * dt));

      const tx = f.x - Math.sin(heading) * back;
      const tz = f.z - Math.cos(heading) * back;
      camY += (ky - camY) * (1 - Math.exp(-c.heightRate * dt));
      if (Math.abs(ky - camY) > 8) camY = ky; // reaparición o caída larga: sin arrastre
      if (Math.hypot(tx - pos.x, tz - pos.z) > 40) {
        pos.set(tx, c.up, tz); // teletransporte (reinicio): sin resorte
        vel.set(f.vx, 0, f.vz);
      }
      dipV += Math.min(DIP_MAX, land * c.landDip) * DIP_RATE * Math.E;
      let left = Math.min(dt, 0.05);
      while (left > 1e-6) {
        const h = Math.min(1 / 120, left);
        left -= h;
        vel.x += (c.posStiffness * (tx - pos.x) + c.posDamping * (f.vx - vel.x)) * h;
        vel.z += (c.posStiffness * (tz - pos.z) + c.posDamping * (f.vz - vel.z)) * h;
        pos.x += vel.x * h;
        pos.z += vel.z * h;
        dipV -= (DIP_RATE * DIP_RATE * dip + 2 * DIP_RATE * dipV) * h;
        dip += dipV * h;
      }
      pos.y = camY + c.up - dip;
      const ground = floor ? floor(pos.x, pos.z) : -Infinity;
      if (pos.y < ground + c.floorClearance) pos.y = ground + c.floorClearance;

      camera.position.copy(pos);
      camera.up.set(0, 1, 0);
      camera.lookAt(f.x, ky + c.lookHeight, f.z);

      const rollTarget = Math.max(-1, Math.min(1, (f.yawRate * 1.2) / 1)) * c.camRoll * (Math.PI / 180) * Math.min(1, f.speedRatio * 2);
      rollBlend += (rollTarget - rollBlend) * (1 - Math.exp(-6 * dt));
      camera.rotateZ(rollBlend);

      // Sacudida: por choque (impact) y vibración leve fuera de la Pista.
      t += dt;
      const amp = c.shake * (Math.min(1, f.impact / 15) * 0.25 + (f.offTrack ? 0.015 * Math.min(1, f.speedRatio * 3) : 0));
      if (amp > 0) {
        camera.translateX(amp * (Math.sin(t * 83) * 0.6 + Math.sin(t * 51 + 2) * 0.4));
        camera.translateY(amp * (Math.sin(t * 97 + 1) * 0.6 + Math.sin(t * 43) * 0.4));
      }

      boostBlend += ((f.boosting ? 1 : 0) - boostBlend) * (1 - Math.exp(-8 * dt));
      const fov = c.fovMin + (c.fovMax - c.fovMin) * Math.min(1, Math.max(0, f.speedRatio)) + c.fovBoost * boostBlend;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    },
  };
}
