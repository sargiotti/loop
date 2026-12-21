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

// Llama del Mini-turbo y del Nitro: lengua plana de cómic en tres capas de color, con la punta en picos que cambian a
// saltos. Sale hacia atrás del kart (el modelo mira a -Z) y gira sobre su eje para mostrar siempre la cara a la cámara.
// Es opaca y entra al pase de tinta, que le dibuja el borde y tapa las líneas de lo que queda detrás.
const FLAME_LAYERS = [
  { color: 0xf0480f, w: 1, l: 1 },
  { color: 0xffa51f, w: 0.68, l: 0.7 },
  { color: 0xfff2b8, w: 0.36, l: 0.42 },
];
const FLAME_REACH = [0.5, 0.8, 1, 0.74, 0.55]; // largo de cada pico, de un lado al otro
const FLAME_W = 0.3; // m de semiancho
const FLAME_L = 1.3; // m de largo
const FLAME_NITRO = { w: 1.55, l: 1.9 }; // el Nitro, contra el Mini-turbo
const FLAME_STEP = 0.07; // s entre dibujos de la punta
const FLAME_GAP = 0.004; // m entre capas, hacia la cámara
const FLAME_IN = 14; // 1/s: con qué rapidez se estira al encender
const RIM = FLAME_REACH.length * 2 + 1; // borde: valle, pico, valle, ... valle
const PTS = RIM + 1; // y el centro, en el caño

const flameMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false });

function flameGeometry(): THREE.BufferGeometry {
  const pos = new Float32Array(FLAME_LAYERS.length * PTS * 3);
  const col = new Float32Array(pos.length);
  const nor = new Float32Array(pos.length);
  const idx: number[] = [];
  const c = new THREE.Color();
  FLAME_LAYERS.forEach((layer, k) => {
    c.set(layer.color);
    for (let i = 0; i < PTS; i++) {
      const o = k * PTS + i;
      col.set([c.r, c.g, c.b], o * 3);
      nor[o * 3 + 1] = 1;
      // Cada pico es un triángulo, y un abanico desde el centro cubre lo de adentro: ninguna cara se da vuelta al moverse
      // la punta (de espaldas, su normal cambiaba y la tinta la manchaba).
      if (i % 2 === 1 && i < RIM) idx.push(o - 1, o, o + 1, o - 1, o + 1, k * PTS + RIM);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

// Dibujo nuevo de la llama: los picos de todas las capas se corren juntos, al azar.
function drawFlame(geo: THREE.BufferGeometry): void {
  const p = geo.attributes.position;
  const sway = (Math.random() - 0.5) * 0.3; // la punta entera se inclina hacia un lado
  const reach = FLAME_REACH.map((r) => r * (0.7 + Math.random() * 0.34));
  FLAME_LAYERS.forEach((layer, k) => {
    const y = k * FLAME_GAP;
    p.setXYZ(k * PTS + RIM, 0, y, 0);
    for (let i = 0; i < RIM; i++) {
      const end = i === 0 || i === RIM - 1;
      const u = end ? (i === 0 ? -0.6 : 0.6) : (i / (RIM - 1)) * 2 - 1; // -1..1 a lo ancho
      const tip = i % 2 === 1 ? reach[(i - 1) / 2] : 0;
      const near = i % 2 === 1 ? tip : end ? 0.05 : 0.62 * Math.min(reach[i / 2 - 1], reach[i / 2]);
      p.setXYZ(k * PTS + i, (u * (1 - 0.35 * near) + sway * near) * layer.w, y, near * layer.l);
    }
  });
  p.needsUpdate = true;
}

export function createFlame(kart: THREE.Group) {
  const geo = flameGeometry();
  drawFlame(geo);
  const flame = new THREE.Mesh(geo, flameMaterial);
  flame.position.set(0, 0.35, 0.8);
  flame.frustumCulled = false; // los vértices cambian: la esfera de la geometría no sirve
  flame.visible = false;
  const chassis = kart.getObjectByName('chassis') ?? kart;
  chassis.add(flame); // va con la carrocería
  const eye = new THREE.Vector3();
  let next = 0; // s hasta el próximo dibujo
  let grow = 0; // 0..1
  return {
    update(boosting: boolean, dt: number, nitro: boolean, camera: THREE.Vector3): void {
      flame.visible = boosting;
      if (!boosting) {
        grow = 0;
        return;
      }
      next -= dt;
      if (next <= 0) {
        next = FLAME_STEP;
        drawFlame(geo);
      }
      grow += (1 - grow) * (1 - Math.exp(-FLAME_IN * dt));
      flame.scale.set(FLAME_W * (nitro ? FLAME_NITRO.w : 1), 1, FLAME_L * (nitro ? FLAME_NITRO.l : 1) * grow);
      chassis.worldToLocal(eye.copy(camera)).sub(flame.position);
      flame.rotation.z = -Math.atan2(eye.x, eye.y); // +Y del dibujo hacia la cámara
    },
  };
}
