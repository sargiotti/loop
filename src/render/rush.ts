import * as THREE from 'three';
import { readPref, writePref } from '../prefs';
import { kartConfig } from '../sim/kartConfig';
import { quality } from './quality';

// Sensación de velocidad a tope (H1-08): después de un rato derecho a máxima, el ojo se acostumbra y parece que el kart
// frena. Líneas de viento en los bordes, con ráfagas irregulares que también mueven la cámara y el sonido. No toca la sim.
export const rushConfig = {
  wait: 1.5, // s a tope y derecho antes de aparecer
  rise: 1.6, // s hasta quedar pleno
  fall: 0.25, // s para irse al doblar, frenar o derrapar
  gap: [1.8, 3.2], // s entre ráfagas
  gustTime: 1.3, // s que dura cada una
  lines: 0.85, // 0..1: opacidad de las líneas
};

const PREF = 'loop.speedLines';
let enabled = readPref(PREF) !== 'off';
export const getSpeedLines = (): boolean => enabled;
export function setSpeedLines(on: boolean): void {
  enabled = on;
  writePref(PREF, on ? 'on' : 'off');
}

export interface Rush {
  level: number; // 0..1: hace rato que va a tope
  gust: number; // 0..1: ráfaga en curso
}

export interface RushInput {
  speed: number;
  yawRate: number;
  drifting: boolean;
  boosting: boolean;
  airborne: boolean;
  offTrack: boolean;
  spinning: boolean;
  respawning: boolean;
  impact: number;
}

const FAST = 0.92; // fracción del crucero
const STRAIGHT = 0.3; // rad/s: corregir el rumbo no corta el efecto
const FORGIVE = 0.25; // s de desvío que se perdonan

export function createRush(random: () => number = Math.random) {
  const out: Rush = { level: 0, gust: 0 };
  let held = 0;
  let off = 0;
  let next = 0; // s hasta la próxima ráfaga
  let age = Infinity;
  let power = 1;
  return {
    update(f: RushInput | undefined, dt: number): Rush {
      const cruise = Math.min(kartConfig.maxSpeed, kartConfig.accel / kartConfig.drag);
      const broken = !f || f.drifting || f.offTrack || f.spinning || f.respawning || f.impact > 3 || f.speed < cruise * FAST;
      off = broken ? FORGIVE : f.airborne || Math.abs(f.yawRate) > STRAIGHT ? off + dt : 0;
      const on = off < FORGIVE;
      held = on ? held + dt : 0;
      // El Mini-turbo ya tiene su propio efecto: mientras dura, este espera.
      const show = enabled && held > rushConfig.wait && !f?.boosting;
      out.level = show ? Math.min(1, out.level + dt / rushConfig.rise) : Math.max(0, out.level - dt / rushConfig.fall);
      if (out.level === 0) {
        next = 0.4;
        age = Infinity;
      } else if (show && (next -= dt) <= 0) {
        next = rushConfig.gap[0] + (rushConfig.gap[1] - rushConfig.gap[0]) * random() + rushConfig.gustTime;
        age = 0;
        power = 0.7 + 0.3 * random();
      }
      age += dt;
      const u = age / rushConfig.gustTime;
      const env = u >= 1 ? 0 : u < 0.25 ? u / 0.25 : (1 - u) / 0.75; // entra rápido, se va lento
      out.gust = env * env * (3 - 2 * env) * power * out.level;
      return out;
    },
  };
}

const VERT = /* glsl */ `
attribute vec4 seed; // ángulo, radio (0..1), fase (0..1), turno (0..1)
uniform float uFlow; // m recorridos
uniform vec3 uDir; // hacia dónde va el kart, en coordenadas de cámara
uniform float uShow; // 0..1: cuántas líneas se ven
uniform float uGust;
varying vec2 vP;
varying vec2 vNdc;
varying float vOn;
const float DEPTH = 34.0;
void main() {
  vec3 side = normalize(cross(uDir, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(side, uDir);
  float k = fract(seed.z - uFlow * (0.85 + 0.3 * seed.w) / DEPTH);
  float r = 2.6 + 3.4 * seed.y;
  vec3 c = (side * cos(seed.x) * 1.25 + up * sin(seed.x)) * r;
  float near = 1.2 + k * DEPTH;
  float len = 4.0 + 4.0 * seed.w + 7.0 * uGust;
  vec4 a = projectionMatrix * vec4(c + uDir * near, 1.0);
  vec4 b = projectionMatrix * vec4(c + uDir * (near + len), 1.0);
  vec2 aspect = vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);
  vec2 d = normalize((a.xy / a.w - b.xy / b.w) * aspect);
  vec4 p = position.y < 0.5 ? a : b;
  p.xy += vec2(-d.y, d.x) / aspect * position.x * (position.y < 0.5 ? 0.013 : 0.002) * p.w;
  gl_Position = p;
  vP = position.xy;
  vNdc = p.xy / p.w;
  vOn = smoothstep(seed.w - 0.08, seed.w + 0.08, uShow) * smoothstep(1.0, 0.75, k);
}`;

const FRAG = /* glsl */ `
uniform float uAlpha;
varying vec2 vP;
varying vec2 vNdc;
varying float vOn;
void main() {
  float edge = smoothstep(0.38, 0.8, length(vNdc * vec2(0.95, 1.0))); // el centro queda limpio
  float ends = smoothstep(0.0, 0.12, vP.y) * smoothstep(1.0, 0.45, vP.y);
  float a = uAlpha * vOn * edge * ends * smoothstep(1.0, 0.6, abs(vP.x));
  if (a < 0.004) discard;
  gl_FragColor = vec4(0.95, 0.97, 1.0, a);
}`;

// Líneas de viento: cintas finas alrededor de la cámara, que vienen de frente. Una sola llamada de dibujo.
export function createWindLines(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const n = quality.level === 'low' ? 32 : 64;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) seed.set([-0.45 + ((i * 0.618034) % 1) * (Math.PI + 0.9), (i * 0.754878) % 1, (i * 0.56984) % 1, (i + 0.5) / n], i * 4);
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = n;
  const u = { uFlow: { value: 0 }, uDir: { value: new THREE.Vector3(0, 0, -1) }, uShow: { value: 0 }, uGust: { value: 0 }, uAlpha: { value: 0 } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  mesh.name = 'wind-lines';
  mesh.frustumCulled = false;
  mesh.renderOrder = 50;
  mesh.visible = false;
  scene.add(mesh);
  return {
    update(rush: Rush | undefined, vx: number, vy: number, vz: number, dt: number): void {
      mesh.visible = !!rush && rush.level > 0.01;
      if (!rush || !mesh.visible) return;
      const speed = Math.hypot(vx, vz);
      u.uFlow.value += dt * speed * (1.15 + 0.7 * rush.gust);
      camera.updateMatrixWorld();
      u.uDir.value.set(vx, vy, vz).normalize().transformDirection(camera.matrixWorldInverse);
      u.uShow.value = 0.32 * rush.level + 0.68 * rush.gust;
      u.uGust.value = rush.gust;
      u.uAlpha.value = rushConfig.lines * (0.6 + 0.4 * rush.gust) * Math.min(1, rush.level * 1.5);
    },
  };
}
