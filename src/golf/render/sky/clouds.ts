// Nubes con cuerpo: cúmulos redondos entre las islas y los copetes que bordean el río de nube.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { quality } from '../../../render/quality';
import { random } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import { air, MOVE, shared } from '../beach/kit';
import { day } from './light';

const low = quality.level === 'low';
export interface Puff { x: number; y: number; z: number; size: number; turn: number; long?: number }
let shapes: { heap: THREE.BufferGeometry; ball: THREE.BufferGeometry } | null = null;
function getShapes(): NonNullable<typeof shapes> {
  if (shapes) return shapes;
  const ball = (x: number, y: number, z: number, r: number): THREE.BufferGeometry => {
    const g = new THREE.SphereGeometry(r, low ? 9 : 14, low ? 6 : 10);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, p.getY(i) * 0.42); // chata abajo
    return g.translate(x, y, z);
  };
  const heap = mergeGeometries([ball(0, 0.1, 0, 0.52), ball(0.52, 0, 0.08, 0.36), ball(-0.55, 0.02, -0.04, 0.38), ball(0.24, 0.02, 0.36, 0.34), ball(-0.24, 0, 0.34, 0.33), ball(0.94, -0.06, 0, 0.22), ball(-0.95, -0.05, 0.06, 0.24), ball(0.1, 0.36, -0.06, 0.34)]);
  return (shapes = { heap: shared(heap), ball: shared(ball(0, 0, 0, 1)) });
}
// Para la pasada de tinta: la nube tapa las líneas de lo que tiene atrás sin llevar una propia (alfa 0,3, ver ink-pass).
const softInk = (move: string): THREE.ShaderMaterial => shared(new THREE.ShaderMaterial({
  uniforms: { uTime: air.time }, side: THREE.DoubleSide,
  vertexShader: `uniform float uTime; varying vec3 vN;
void main() { mat4 m = modelMatrix;
#ifdef USE_INSTANCING
  m = m * instanceMatrix;
#endif
  vec4 w = m * vec4(position, 1.0); ${move} vN = normalize(mat3(viewMatrix) * mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: 'varying vec3 vN; void main() { gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, 0.3); }',
}));
const DRIFT = `w.xz += vec2(sin(uTime * 0.05 + m[3].z * 0.02), cos(uTime * 0.04 + m[3].x * 0.02)) * ${(4 * MOVE).toFixed(1)};`;
export const cloudInk = { still: softInk(''), drift: softInk(DRIFT) };
// Blanca arriba y celeste (o lila) abajo, en dos tonos con el borde dibujado, como en una historieta.
function cloudMaterial(hour: number, drift: boolean): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: air.time, cLit: { value: day('seaLit', hour) }, cDark: { value: day('seaDark', hour) } },
    vertexShader: `uniform float uTime; varying vec3 vN, vP; varying float vFogDepth;
void main() { mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.0); ${drift ? DRIFT : ''}
  vN = normalize(mat3(m) * normal); vP = position; vec4 v = viewMatrix * w; vFogDepth = -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `uniform vec3 cLit, cDark, fogColor; uniform float fogNear, fogFar; varying vec3 vN, vP; varying float vFogDepth;
void main() { float k = normalize(vN).y * 0.62 + vP.y * 0.5 + 0.10 * sin(vP.x * 9.0 + vP.z * 7.0);
  vec3 mid = mix(cDark, cLit, 0.62); vec3 c = mix(cDark, mid, smoothstep(-0.24, -0.14, k)); c = mix(c, cLit * 1.04, smoothstep(0.08, 0.17, k));
  gl_FragColor = vec4(mix(c, fogColor, 0.8 * smoothstep(fogNear, fogFar, vFogDepth)), 1.0);
  #include <colorspace_fragment>
}`,
  });
  mat.userData.inkNormal = drift ? cloudInk.drift : cloudInk.still;
  return mat;
}
function lay(list: readonly Puff[], shape: THREE.BufferGeometry, mat: THREE.Material, flat: number, name: string): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(shape, mat, list.length);
  const o = new THREE.Object3D();
  list.forEach((p, i) => {
    o.position.set(p.x, p.y, p.z);
    o.rotation.y = p.turn;
    o.scale.set(p.size * (p.long ?? 1), p.size * flat, p.size);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  });
  m.computeBoundingSphere();
  m.name = name;
  return m;
}
export const heaps = (list: readonly Puff[], hour: number): THREE.InstancedMesh => lay(list, getShapes().heap, cloudMaterial(hour, true), 0.8, 'cumulos');

// Copetes a los dos lados del caminito y alrededor de la hoya de arriba. Son bajos: no tapan la pelota.
export function banks(hole: Hole, hour: number, more: readonly Puff[] = []): THREE.InstancedMesh | null {
  const list: Puff[] = [...more];
  const r = random(hole.def.seed + 17);
  for (const [k, q] of (hole.def.chutes ?? []).filter((c) => !c.air).entries()) {
    const path = hole.chutes[k];
    const [half, bowl] = [(q.r ?? 2.3) * 0.9144, (q.bowl ?? 7) * 0.9144];
    for (let i = 1; i < path.length - 2; i++) {
      const [a, b] = [path[i - 1], path[i + 1]];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const gap = Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
      for (const s of [-1, 1]) {
        if (r() > gap / (low ? 1.5 : 0.8)) continue;
        const d = half * (1.02 + 0.42 * r() ** 1.5);
        const [x, z] = [path[i].x - ((b.z - a.z) / l) * s * d, path[i].z + ((b.x - a.x) / l) * s * d];
        if (Math.hypot(x - path[0].x, z - path[0].z) > bowl) list.push({ x, z, y: hole.top(x, z) - 0.12, size: 0.36 + 0.7 * r() ** 2, turn: r() * 6.28, long: 1 + 0.6 * r() });
      }
    }
    for (let i = 0, n = Math.round(bowl * (low ? 3 : 5)); i < n; i++) {
      const a = (i / n) * 6.28319;
      const d = bowl * (0.92 + 0.18 * r());
      const [x, z] = [path[0].x + Math.cos(a) * d, path[0].z + Math.sin(a) * d];
      if (hole.field('path', x, z) > -0.35) list.push({ x, z, y: hole.top(x, z) - 0.15, size: 0.45 + 0.9 * r() ** 1.6, turn: r() * 6.28, long: 1 + 0.6 * r() });
    }
  }
  return list.length ? lay(list, getShapes().ball, cloudMaterial(hour, false), 0.72, 'copetes') : null;
}
