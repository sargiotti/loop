// Faroles de papel: guirnaldas entre postes (en algunos Hoyos cruzan el vacío justo por donde va el atajo), los de las barandas de los puentes y los que suben al cielo.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { quality } from '../../../render/quality';
import { random } from '../../sim/hole';
import { air, MOVE, shared } from '../beach/kit';
import { fill } from '../beach/plants';

const low = quality.level === 'low';
export interface Lamp { x: number; y: number; z: number; size: number; tint: number } // el punto de donde cuelga
export const PAPER = [0xff7a3c, 0xff5148, 0xffb03c, 0xff7a3c, 0xff5148, 0x46c4b4] as const;

let paper: THREE.BufferGeometry | null = null;
function lanternShape(): THREE.BufferGeometry {
  // 1 = 1 m de alto, cuelga de y = 0. `part`: 0 papel, 1 tapas, 2 borla
  if (paper) return paper;
  const seg = low ? 8 : 12;
  const body = new THREE.LatheGeometry([[0.13, -0.16], [0.27, -0.23], [0.35, -0.36], [0.365, -0.48], [0.33, -0.62], [0.24, -0.74], [0.13, -0.8]].map(([x, y]) => new THREE.Vector2(x, y)).reverse(), seg);
  const cap = (y: number): THREE.BufferGeometry => new THREE.CylinderGeometry(0.15, 0.15, 0.06, seg).translate(0, y, 0);
  const part = (g: THREE.BufferGeometry, v: number): THREE.BufferGeometry => {
    fill(g, 'part', 1, () => v);
    return g;
  };
  paper = shared(mergeGeometries([
    part(body, 0), part(cap(-0.14), 1), part(cap(-0.82), 1), part(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 4).translate(0, -0.06, 0), 1),
    part(new THREE.CylinderGeometry(0.03, 0.055, 0.24, 6).translate(0, -0.98, 0), 2),
  ]));
  return paper;
}

export function lanterns(list: readonly Lamp[], power: number, o: { float?: boolean } = {}): THREE.Group {
  const group = new THREE.Group();
  if (!list.length) return group;
  const u = { uTime: air.time, uWind: air.wind, uPower: { value: power } };
  const swing = o.float
    ? `float ride = fract(uTime * 0.004 * (0.7 + 0.6 * aRnd) + aRnd * 7.0); vec3 at = instanceMatrix[3].xyz + vec3(sin(uTime * 0.11 + aRnd * 40.0) * 5.0 + ride * 26.0 * uWind.x, ride * 95.0, cos(uTime * 0.09 + aRnd * 30.0) * 5.0 + ride * 26.0 * uWind.z); float seen = smoothstep(0.0, 0.08, ride) * (1.0 - smoothstep(0.86, 1.0, ride));`
    : `vec3 at = instanceMatrix[3].xyz; float seen = 1.0;`;
  const place = `${swing}
  float s = length(instanceMatrix[0].xyz);
  float tilt = (0.05 + 0.10 * uWind.y * (0.6 + 0.4 * sin(uTime * 1.4 + aRnd * 30.0))) * ${o.float ? '0.3' : MOVE.toFixed(2)};
  vec3 p = position * s * seen; p.xz += uWind.xz * (-p.y) * tilt; p.y *= 1.0;
  p.xz += vec2(sin(uTime * 1.1 + aRnd * 20.0), cos(uTime * 0.9 + aRnd * 25.0)) * (-p.y) * 0.035;`;
  const rnd = new THREE.InstancedBufferAttribute(Float32Array.from({ length: list.length }, (_, i) => (i * 0.61803) % 1), 1);
  const geo = new THREE.BufferGeometry();
  const base = lanternShape();
  geo.index = base.index;
  for (const k of Object.keys(base.attributes)) geo.setAttribute(k, base.attributes[k]);
  geo.setAttribute('aRnd', rnd);
  const mat = new THREE.ShaderMaterial({
    uniforms: u, fog: false,
    vertexShader: `attribute float part, aRnd; uniform float uTime; uniform vec3 uWind; varying vec3 vP, vTint; varying float vPart, vRnd, vRim;
void main() { ${place} vP = position; vPart = part; vRnd = aRnd; vTint = instanceColor; vec4 m = viewMatrix * vec4(at + p, 1.0); vRim = abs(dot(normalize(normalMatrix * normal), normalize(m.xyz))); gl_Position = projectionMatrix * m; }`,
    fragmentShader: `varying vec3 vP, vTint; varying float vPart, vRnd, vRim; uniform float uTime, uPower;
void main() {
  float glow = exp(-pow((vP.y + 0.56) * 3.1, 2.0)) * smoothstep(0.1, 1.0, vRim);
  float beat = 0.94 + 0.06 * sin(uTime * 2.3 + vRnd * 50.0) * sin(uTime * 3.7 + vRnd * 90.0);
  float rib = smoothstep(0.10, 0.20, abs(fract(vP.y * 9.0) - 0.5));
  vec3 c = vTint * mix(0.55, 1.0, rib) * (0.70 + 0.30 * uPower);
  c = mix(c, mix(vTint * 2.0, vec3(1.5, 0.92, 0.38), 0.6), glow * glow * 0.8 * min(1.0, uPower) * mix(0.75, 1.0, rib)) * beat;
  if (vPart > 0.5) c = vPart > 1.5 ? vTint * 0.8 : vec3(0.20, 0.09, 0.13);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`,
  });
  mat.userData.inkNormal = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: `attribute float aRnd; uniform float uTime; uniform vec3 uWind; varying vec3 vN; void main() { ${place} vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * viewMatrix * vec4(at + p, 1.0); }`,
    fragmentShader: 'varying vec3 vN; void main() { gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, 1.0); }',
  });
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  const e = new THREE.Matrix4();
  const c = new THREE.Color();
  list.forEach((l, i) => {
    e.makeScale(l.size, l.size, l.size).setPosition(l.x, l.y, l.z);
    m.setMatrixAt(i, e);
    m.setColorAt(i, c.set(l.tint));
  });
  m.frustumCulled = false;
  m.name = 'faroles';
  group.add(m);

  // Halo: una mancha de luz que siempre mira a la cámara
  const halo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  halo.index = quad.index;
  halo.setAttribute('position', quad.attributes.position);
  halo.setAttribute('uv', quad.attributes.uv);
  halo.setAttribute('aRnd', rnd);
  halo.setAttribute('spot', new THREE.InstancedBufferAttribute(Float32Array.from(list.flatMap((l) => [l.x, l.y - 0.5 * l.size, l.z, l.size])), 4));
  halo.setAttribute('tint', new THREE.InstancedBufferAttribute(Float32Array.from(list.flatMap((l) => c.set(l.tint).toArray())), 3));
  halo.instanceCount = list.length;
  const h = new THREE.Mesh(halo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: u, fog: false,
    vertexShader: `attribute vec4 spot; attribute vec3 tint; attribute float aRnd; uniform float uTime, uPower; uniform vec3 uWind; varying vec2 vUv; varying vec3 vC;
void main() { ${swing.replace(/instanceMatrix\[3\]\.xyz/g, 'spot.xyz')} vec4 m = viewMatrix * vec4(at, 1.0); float far = -m.z; m.xy += position.xy * spot.w * 4.6; m.z += spot.w * 0.5; vUv = uv - 0.5;
  vC = mix(tint, vec3(1.0, 0.62, 0.28), 0.5) * uPower * 0.40 * seen * (1.0 - 0.75 * smoothstep(60.0, 420.0, far)); gl_Position = projectionMatrix * m; }`,
    fragmentShader: 'varying vec2 vUv; varying vec3 vC; void main() { float d = 1.0 - min(1.0, length(vUv) * 2.0); gl_FragColor = vec4(vC * d * d * (0.4 + 0.6 * d), 1.0); }',
  }));
  h.frustumCulled = false;
  h.renderOrder = 3;
  h.userData.noInk = true;
  h.name = 'halos';
  group.add(h);
  return group;
}

export type Point = readonly [x: number, y: number, z: number];
// Punto de una soga colgada entre dos alturas; `sag`: cuánto baja al medio.
export const hang = (a: Point, b: Point, sag: number, t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
export function rope(list: readonly { a: Point; b: Point; sag: number; r?: number }[]): THREE.Mesh | null {
  if (!list.length) return null;
  const g = mergeGeometries(list.map(({ a, b, sag, r = 0.028 }) => {
    const n = Math.max(8, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 2.5));
    const pts = Array.from({ length: n + 1 }, (_, i) => new THREE.Vector3(...hang(a, b, sag, i / n)));
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, r, 4);
  }));
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x5c3038 }));
  m.name = 'sogas';
  m.userData.noInk = true;
  return m;
}

// Puente colgante de tablas entre dos bordes, con baranda de soga y farolitos. Si sube mucho, las tablas quedan a nivel: es una escalera.
export function bridge(a: Point, b: Point, sag: number, wide: number, seed: number): { group: THREE.Group; lamps: Lamp[]; ropes: { a: Point; b: Point; sag: number; r?: number }[] } {
  const group = new THREE.Group();
  const long = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const stairs = Math.abs(b[1] - a[1]) / long > 0.265;
  const n = Math.round(stairs ? Math.abs(b[1] - a[1]) / 0.3 : long / 0.62);
  const r = random(seed);
  const turn = Math.atan2(b[0] - a[0], b[2] - a[2]);
  const board = new THREE.InstancedMesh(new THREE.BoxGeometry(wide, stairs ? 0.16 : 0.09, stairs ? (long / n) * 1.12 : 0.5), new THREE.MeshLambertMaterial({ color: 0xffffff }), n + 1);
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  for (let i = 0; i <= n; i++) {
    o.position.set(...hang(a, b, sag, i / n));
    o.rotation.set(stairs ? 0 : Math.atan((-(b[1] - a[1]) + sag * 4 * (1 - (2 * i) / n)) / long), turn + 0.05 * (r() - 0.5), 0.04 * (r() - 0.5), 'YXZ');
    o.scale.set(0.94 + 0.1 * r(), 1, 1);
    o.updateMatrix();
    board.setMatrixAt(i, o.matrix);
    board.setColorAt(i, c.set([0xc98a5a, 0xb87850, 0xd89c68][Math.floor(r() * 3)]));
  }
  board.castShadow = board.receiveShadow = true;
  board.computeBoundingSphere();
  board.name = 'puente';
  group.add(board);
  const lamps: Lamp[] = [];
  const [sx, sz] = [Math.cos(turn) * wide * 0.52, -Math.sin(turn) * wide * 0.52];
  const ropes = [-1, 1].flatMap((s) => {
    const side = (p: Point, up: number): Point => [p[0] + sx * s, p[1] + up, p[2] + sz * s];
    const [p, q] = [side(a, 1.15), side(b, 1.15)];
    for (let i = 1, m = Math.floor(long / 7); i < m; i++) {
      const t = (i + (s > 0 ? 0 : 0.5)) / m;
      const [x, y, z] = hang(p, q, sag * 0.92, t);
      lamps.push({ x, y, z, size: 0.42, tint: PAPER[i % 3] });
    }
    return [{ a: p, b: q, sag: sag * 0.92, r: 0.035 }, { a: side(a, 0), b: side(b, 0), sag, r: 0.045 }, ...Array.from({ length: Math.floor(long / 3.5) }, (_, i) => {
      const t = (i + 0.5) / Math.floor(long / 3.5);
      return { a: hang(p, q, sag * 0.92, t), b: hang(side(a, 0), side(b, 0), sag, t).map((v, k) => v + (k === 0 ? 0.001 : 0)) as [number, number, number], sag: 0, r: 0.02 };
    })];
  });
  return { group, lamps, ropes };
}
