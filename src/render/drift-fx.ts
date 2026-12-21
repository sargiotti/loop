import * as THREE from 'three';

// Colores de chispas por nivel de Derrape (índice 1..3): frío, cálido, intenso.
export const DRIFT_SPARK_COLORS: Record<1 | 2 | 3, number> = {
  1: 0x66ccff,
  2: 0xffa030,
  3: 0xff2a5a,
};

const MAX_SPARKS = 160;
const SPARK_LIFE = 0.35; // s
const SPARKS_PER_SECOND = 90; // por rueda

// Chispas (Points en espacio de mundo) en las ruedas traseras y llama del Mini-turbo.
export function createDriftFx(scene: THREE.Scene, kart: THREE.Group) {
  const pos = new Float32Array(MAX_SPARKS * 3);
  const col = new Float32Array(MAX_SPARKS * 3);
  const vel = new Float32Array(MAX_SPARKS * 3);
  const life = new Float32Array(MAX_SPARKS); // 0 = libre
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const points = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 0.28,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  points.frustumCulled = false;
  scene.add(points);

  const wheels = ['wheel_rl', 'wheel_rr'].map((n) => kart.getObjectByName(n));
  const wheelPos = new THREE.Vector3();
  const color = new THREE.Color();
  let cursor = 0;
  let emitAcc = 0;

  // Llama: cono detrás del kart (el modelo mira a -Z, la parte trasera es +Z).
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 1.4, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  flame.rotation.x = Math.PI / 2; // punta hacia +Z
  flame.position.set(0, 0.35, 1.5);
  flame.visible = false;
  (kart.getObjectByName('chassis') ?? kart).add(flame); // va con la carrocería
  let flicker = 0;

  function emit(p: THREE.Vector3, level: 1 | 2 | 3): void {
    const i = cursor;
    cursor = (cursor + 1) % MAX_SPARKS;
    pos[i * 3] = p.x;
    pos[i * 3 + 1] = p.y;
    pos[i * 3 + 2] = p.z;
    vel[i * 3] = (Math.random() - 0.5) * 3;
    vel[i * 3 + 1] = 1 + Math.random() * 2.5;
    vel[i * 3 + 2] = (Math.random() - 0.5) * 3;
    color.set(DRIFT_SPARK_COLORS[level]);
    col[i * 3] = color.r;
    col[i * 3 + 1] = color.g;
    col[i * 3 + 2] = color.b;
    life[i] = SPARK_LIFE;
  }

  return {
    update(drifting: boolean, level: number, boosting: boolean, dt: number, nitro = false): void {
      if (drifting && level >= 1) {
        kart.updateMatrixWorld(true);
        emitAcc += SPARKS_PER_SECOND * dt;
        while (emitAcc >= 1) {
          emitAcc -= 1;
          for (const w of wheels) {
            if (!w) continue;
            w.getWorldPosition(wheelPos);
            wheelPos.y = 0.1;
            emit(wheelPos, Math.min(3, level) as 1 | 2 | 3);
          }
        }
      } else {
        emitAcc = 0;
      }
      for (let i = 0; i < MAX_SPARKS; i++) {
        if (life[i] <= 0) {
          col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0; // aditivo: negro = invisible
          continue;
        }
        life[i] -= dt;
        vel[i * 3 + 1] -= 9 * dt;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] = Math.max(0.02, pos[i * 3 + 1] + vel[i * 3 + 1] * dt);
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        const fade = Math.max(0, life[i] / SPARK_LIFE);
        col[i * 3] *= fade > 0 ? 1 - dt / SPARK_LIFE / fade : 0;
        col[i * 3 + 1] *= fade > 0 ? 1 - dt / SPARK_LIFE / fade : 0;
        col[i * 3 + 2] *= fade > 0 ? 1 - dt / SPARK_LIFE / fade : 0;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;

      flame.visible = boosting;
      if (boosting) {
        flicker += dt * 40;
        const big = nitro ? 1.8 : 1; // Nitro: llama más grande que la del Mini-turbo
        flame.scale.set(big, big * (0.8 + 0.3 * Math.sin(flicker)), big);
      }
    },
  };
}
