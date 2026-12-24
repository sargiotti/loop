// Trazos de aire: líneas finas que se dibujan y se borran solas hacia donde sopla el viento. Pocas con viento flojo; más, más largas y
// más rápidas con viento fuerte. Una sola malla: el recorrido lo hace la placa y acá solo se decide dónde nace cada uno.
import * as THREE from 'three';
import { quality } from '../../render/quality';
import { MOVE } from './beach/kit';

const SEGMENTS = 44;
const MAX = quality.level === 'low' ? 4 : 7;

export function createGusts(scene: THREE.Scene) {
  const geo = new THREE.InstancedBufferGeometry();
  const strip = new Float32Array((SEGMENTS + 1) * 2 * 3);
  for (let i = 0; i <= SEGMENTS; i++) strip.set([i / SEGMENTS, -1, 0, i / SEGMENTS, 1, 0], i * 6);
  geo.setAttribute('position', new THREE.BufferAttribute(strip, 3));
  geo.setIndex(Array.from({ length: SEGMENTS }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3]).flat());
  const from = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); // dónde empieza y cuándo nació
  const look = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); // escala, fase, rulo (radio en m) y en qué parte va el rulo
  geo.setAttribute('aFrom', from);
  geo.setAttribute('aLook', look);
  geo.instanceCount = MAX;
  const u = {
    uTime: { value: 0 }, uDir: { value: new THREE.Vector2(0, -1) }, uWide: { value: 0.0022 }, uFade: { value: 0 },
    uRun: { value: new THREE.Vector3(1, 1, 1) }, // m por segundo, largo del camino y largo del trazo
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: u,
    vertexShader: `attribute vec4 aFrom, aLook; uniform float uTime, uWide; uniform vec2 uDir; uniform vec3 uRun; varying float vA, vS;
vec3 at(float s) {
  float curl = aLook.z, start = aLook.w * uRun.y, around = 6.2832 * curl;
  float turn = curl > 0.0 ? clamp((s - start) / around, 0.0, 1.0) : 0.0;
  float ahead = s - turn * around * 0.86 + curl * sin(turn * 6.2832); // el rulo casi no avanza mientras gira
  float k = s / uRun.y;
  float sway = sin(k * 5.6 + aLook.y) * 1.3, lift = sin(k * 6.4 + aLook.y * 1.7) * 0.95 + curl * (1.0 - cos(turn * 6.2832));
  return aFrom.xyz + aLook.x * (vec3(uDir.x, 0.0, uDir.y) * ahead + vec3(-uDir.y, 0.0, uDir.x) * sway + vec3(0.0, lift, 0.0));
}
void main() {
  float head = (uTime - aFrom.w) * uRun.x, k = position.x;
  float s = clamp(head - uRun.z * (1.0 - k), 0.0, uRun.y);
  float left = clamp(head, 0.0, uRun.y) - clamp(head - uRun.z, 0.0, uRun.y); // lo que se ve ahora: crece al nacer y se achica al irse
  vec4 p = viewMatrix * vec4(at(s), 1.0), q = viewMatrix * vec4(at(s + 0.06), 1.0);
  vec3 side = normalize(cross(q.xyz - p.xyz, p.xyz) + vec3(0.0, 1e-5, 0.0));
  float shape = pow(max(0.0, sin(3.1416 * pow(k, 1.35))), 0.7);
  p.xyz += side * position.y * length(p.xyz) * uWide * (0.25 + 0.75 * shape);
  vA = aLook.x > 0.0 ? shape * smoothstep(0.0, uRun.z * 0.5, left) : 0.0; vS = position.y;
  gl_Position = projectionMatrix * p;
}`,
    fragmentShader: 'uniform float uFade; varying float vA, vS; void main() { gl_FragColor = vec4(1.0, 0.995, 0.97, vA * uFade * (1.0 - 0.6 * vS * vS)); }',
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.userData.noInk = true;
  mesh.renderOrder = 4;
  mesh.visible = false;
  scene.add(mesh);

  let [power, next, slot] = [0, 0, 0];
  const at = new THREE.Vector3();
  const spawn = (time: number, camera: THREE.Camera, ground: (x: number, z: number) => number): void => {
    // Un punto cualquiera de lo que se está viendo, más allá del Jugador; desde arriba todo queda lejos y el trazo crece igual.
    const size = Math.min(5, Math.max(1, (camera.position.y - Math.max(0, ground(camera.position.x, camera.position.z))) / 16));
    at.set((Math.random() - 0.5) * 1.3, 0.02 + Math.random() * 0.6, 0.5).unproject(camera).sub(camera.position).normalize();
    let away = (12 + Math.random() * 17) * size;
    if (at.y < -0.05) away = Math.min(away, ((camera.position.y - Math.max(0, ground(camera.position.x + at.x * away, camera.position.z + at.z * away))) / -at.y) * 0.85);
    at.multiplyScalar(away).add(camera.position);
    at.y = Math.max(at.y, ground(at.x, at.z) + 1.8 * size);
    const back = u.uRun.value.y * 0.5 * size;
    from.setXYZW(slot, at.x - u.uDir.value.x * back, at.y, at.z - u.uDir.value.y * back, time);
    look.setXYZW(slot, size, Math.random() * 6.28, Math.random() < 0.45 ? 0.75 + Math.random() * 0.5 : 0, 0.4 + Math.random() * 0.2);
    from.needsUpdate = look.needsUpdate = true;
    slot = (slot + 1) % MAX;
  };
  return {
    set(angle: number, speed: number): void {
      power = Math.min(1, Math.max(0, (speed - 1) / 8));
      u.uDir.value.set(Math.sin(angle), -Math.cos(angle));
      u.uRun.value.set((6 + 13 * power) * (0.5 + 0.5 * MOVE), 17 + 13 * power, 8 + 7 * power);
      look.array.fill(0);
      look.needsUpdate = true;
      next = 0;
    },
    // `on`: nacen trazos nuevos; al apagarse, los que ya están terminan su camino. `level`: cuánto se ven, 0 los borra enseguida.
    update(dt: number, time: number, camera: THREE.Camera, ground: (x: number, z: number) => number, on: boolean, level: number): void {
      u.uTime.value = time;
      u.uWide.value = innerWidth < 600 ? 0.0031 : 0.0022;
      u.uFade.value += ((0.62 + 0.18 * power) * level - u.uFade.value) * (1 - Math.exp(-(level ? 4 : 9) * dt));
      mesh.visible = u.uFade.value > 0.01;
      if (!on || time < next) return;
      next = time + (3.2 - 2.45 * power) * (0.7 + Math.random() * 0.6) * (MOVE < 1 ? 2 : 1);
      spawn(time, camera, ground);
    },
  };
}
