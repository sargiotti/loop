import * as THREE from 'three';
import { fxConfig } from './fx-config';
import { inkConfig } from './ink-pass';
import { quality } from './quality';
import type { RoadPoint } from './road-surface';

// Colores de chispas por nivel de Derrape (índice 1..3): frío, cálido, intenso.
export const DRIFT_SPARK_COLORS: Record<1 | 2 | 3, number> = {
  1: 0x66ccff,
  2: 0xffa030,
  3: 0xff2a5a,
};

const MAX_SPARKS = 256; // 8 karts en Derrape a la vez: ~170 vivas
const SPARK_LIFE = 0.35; // s
const GRAVITY = 9; // m/s²
const BOUNCE = 0.45; // velocidad que conserva al rebotar
const CLEAR = 0.06; // m del centro de la chispa al suelo: su semilado, para que el asfalto no la corte
const CARRY = 0.65; // fracción de la velocidad del kart que hereda: si no, queda atrás en un frame

// Chispas de Derrape: un solo Points en espacio de mundo, compartido por todos los karts.
export function createSparks(scene: THREE.Scene) {
  const max = Math.round(MAX_SPARKS * quality.particleScale);
  // Las vivas están siempre en [0, n): al morir una, la última ocupa su lugar.
  const pos = new Float32Array(max * 3);
  const col = new Float32Array(max * 3);
  const vel = new Float32Array(max * 3);
  const floor = new Float32Array(max * 3); // suelo como plano: y = a + b·x + c·z
  const life = new Float32Array(max);
  const columns = [pos, col, vel, floor];
  let n = 0;
  const palette = [1, 2, 3].map((l) => new THREE.Color(DRIFT_SPARK_COLORS[l as 1 | 2 | 3]));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.PointsMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  // Con mezcla aditiva la niebla apaga la chispa; el código de three le sumaría el color de la niebla.
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      '#ifdef USE_FOG\ngl_FragColor.rgb *= 1.0 - smoothstep( fogNear, fogFar, vFogDepth );\n#endif',
    );
  };
  mat.customProgramCacheKey = () => 'sparks';
  const points = new THREE.Points(geo, mat);
  points.name = 'sparks';
  points.frustumCulled = false;
  points.visible = false;
  scene.add(points);

  function copy(from: number, to: number): void {
    for (const a of columns) for (let k = 0; k < 3; k++) a[to * 3 + k] = a[from * 3 + k];
    life[to] = life[from];
  }

  return {
    // Chispa en (x, z), sobre el suelo `g`, para un kart que va a (vx, vz) m/s.
    emit(x: number, z: number, g: RoadPoint, gy: number, level: number, vx: number, vz: number): void {
      if (n === max) return;
      const i = n++ * 3;
      const color = palette[Math.max(1, Math.min(3, level)) - 1];
      pos[i] = x;
      pos[i + 1] = gy + CLEAR;
      pos[i + 2] = z;
      vel[i] = vx * CARRY + (Math.random() - 0.5) * 3;
      vel[i + 2] = vz * CARRY + (Math.random() - 0.5) * 3;
      vel[i + 1] = 1 + Math.random() * 2.5 + g.gx * vel[i] + g.gz * vel[i + 2]; // acompaña la pendiente
      floor[i] = gy - g.gx * x - g.gz * z;
      floor[i + 1] = g.gx;
      floor[i + 2] = g.gz;
      col[i] = color.r;
      col[i + 1] = color.g;
      col[i + 2] = color.b;
      life[n - 1] = SPARK_LIFE;
    },
    clear(): void {
      n = 0;
    },
    update(dt: number): void {
      for (let j = n - 1; j >= 0; j--) {
        const left = life[j] - dt;
        if (left <= 0) {
          copy(--n, j);
          continue;
        }
        const fade = left / life[j];
        life[j] = left;
        const i = j * 3;
        vel[i + 1] -= GRAVITY * dt;
        for (let k = 0; k < 3; k++) {
          pos[i + k] += vel[i + k] * dt;
          col[i + k] *= fade;
        }
        const ground = floor[i] + floor[i + 1] * pos[i] + floor[i + 2] * pos[i + 2] + CLEAR;
        if (pos[i + 1] < ground) {
          const slide = floor[i + 1] * vel[i] + floor[i + 2] * vel[i + 2]; // velocidad vertical del suelo bajo la chispa
          pos[i + 1] = ground;
          vel[i + 1] = slide + Math.max(0, slide - vel[i + 1]) * BOUNCE;
        }
      }
      points.visible = n > 0 && fxConfig.sparkSize > 0;
      mat.size = fxConfig.sparkSize * (inkConfig.enabled ? quality.inkScale : 1); // con tinta se dibuja a esa escala
      geo.setDrawRange(0, Math.max(1, n));
      if (n === 0) return;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    },
  };
}

// Llama del Mini-turbo: cono detrás del kart (el modelo mira a -Z, la parte trasera es +Z).
export function createFlame(kart: THREE.Group) {
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 1.4, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  flame.rotation.x = Math.PI / 2; // punta hacia +Z
  flame.position.set(0, 0.35, 1.5);
  flame.visible = false;
  (kart.getObjectByName('chassis') ?? kart).add(flame); // va con la carrocería
  let flicker = 0;
  return {
    update(boosting: boolean, dt: number, nitro: boolean): void {
      flame.visible = boosting;
      if (!boosting) return;
      flicker += dt * 40;
      const big = nitro ? 1.8 : 1; // Nitro: llama más grande que la del Mini-turbo
      flame.scale.set(big, big * (0.8 + 0.3 * Math.sin(flicker)), big);
    },
  };
}
