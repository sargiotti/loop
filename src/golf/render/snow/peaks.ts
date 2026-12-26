// Montañas del fondo y mar de nubes: las cumbres asoman de las nubes, así el barranco no necesita piso.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { random } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import { air, SUN } from '../beach/kit';
import type { Kit } from '../beach/kit';
import { VARYING_W } from '../beach/ground';
import { night } from './light';

const low = quality.level === 'low';
export interface Peak { x: number; z: number; r: number; h: number } // metros del mundo

// Un cerro: filos que bajan de la punta y quebradas entre ellos, con caras planas grandes. La nieve cubre lo alto y termina en zigzag.
export function peaks(list: readonly Peak[], hour: number, seed: number): THREE.Mesh {
  const [pos, snow, index]: [number[], number[], number[]] = [[], [], []];
  const r = random(seed + 211);
  const rings = low ? 6 : 9;
  for (const p of list) {
    const first = pos.length / 3;
    const ridges = 5 + Math.floor(r() * 3);
    const spin = r() * 6.283;
    const cols: { a: number; s: number; j: number; bend: number }[] = []; // s: 1 = filo, 0 = quebrada
    for (let k = 0; k < ridges; k++) {
      const [a0, a1] = [k + (r() - 0.5) * 0.36, k + 0.5 + (r() - 0.5) * 0.3];
      const bend = (r() - 0.5) * 0.5;
      cols.push({ a: a0, s: 0.8 + r() * 0.35, j: 0, bend }, { a: (a0 + a1) / 2, s: 0.42, j: 1, bend }, { a: a1, s: r() * 0.18, j: 0, bend: bend * 0.4 }, { a: (a1 + k + 1) / 2, s: 0.45, j: 1, bend: 0 });
    }
    const n = cols.length;
    pos.push(p.x, p.h, p.z);
    snow.push(1);
    for (let j = 1; j <= rings; j++) {
      const t = (j / rings) ** 1.1;
      cols.forEach((c, i) => {
        const a = -(spin + ((c.a + c.bend * t) / ridges) * 6.283);
        const jag = (r() - 0.5) * 0.09 * Math.sin(Math.min(1, t * 1.6) * 3.1);
        const y = 1 - t - (1 - c.s) * 0.30 * Math.sin(Math.min(1, t * 1.05) * 3.1) * (1 - 0.35 * t) + jag;
        const reach = p.r * t * (1 + 0.14 * (c.s - 0.5));
        pos.push(p.x + Math.cos(a) * reach, j === rings ? -14 : Math.max(-14, p.h * y), p.z + Math.sin(a) * reach);
        snow.push(1 - t * 2.1 + 0.42 * (c.s - 0.5) + (r() - 0.5) * 0.22);
        const [k, m] = [first + 1 + (j - 1) * n + i, first + 1 + (j - 1) * n + ((i + 1) % n)];
        if (j === 1) index.push(first, k, m);
        else index.push(k - n, k, m - n, m - n, k, m);
      });
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('snow', new THREE.Float32BufferAttribute(snow, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  mat.customProgramCacheKey = () => 'golf-peaks';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { cRock: { value: night('peak', hour) }, cDark: { value: night('peakDark', hour) }, cSnow: { value: night('snow', hour) } });
    VARYING_W(sh);
    sh.vertexShader = 'attribute float snow; varying float vSnow;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnow = snow;');
    sh.fragmentShader = 'varying vec3 vW; varying float vSnow; uniform vec3 cRock, cDark, cSnow;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { vec3 g = normalize(cross(dFdx(vW), dFdy(vW)));
    float vein = sin(vW.y * 0.09 + sin(vW.x * 0.03) * 2.0 + sin(vW.z * 0.027) * 2.0);
    vec3 c = mix(cDark, cRock, 0.45 + 0.55 * smoothstep(-0.2, 0.5, vein));
    diffuseColor.rgb = mix(c, cSnow * vec3(1.30, 1.30, 1.36), smoothstep(0.0, 0.025, vSnow + 0.03 * vein)); }`)
      // El aire las aclara, pero nunca las borra: abajo se hunden en la bruma de las nubes
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, clamp(0.42 * smoothstep(fogNear, fogFar, vFogDepth) + 0.62 * (1.0 - smoothstep(6.0, 74.0, vW.y)), 0.0, 0.92));');
  };
  const m = new THREE.Mesh(g, mat);
  m.name = 'cumbres';
  return m;
}

// Mar de nubes: lomas redondas que se mueven apenas, con la luz por arriba y la sombra lila en los huecos.
export function cloudSea(hole: Hole, kit: Kit, hour: number, tone = { lit: night('cloud', hour), dark: night('cloudDark', hour), fog: night('low', hour).lerp(night('horizon', hour), 0.45), cut: 0 }): THREE.Mesh {
  const n = low ? 60 : 130;
  const g = new THREE.PlaneGeometry(2600, 2600, n, n).rotateX(-Math.PI / 2);
  // Más fino cerca del Hoyo
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [u, v] = [p.getX(i) / 1300, p.getZ(i) / 1300];
    p.setXYZ(i, Math.sign(u) * Math.abs(u) ** 1.7 * 1700, 0, Math.sign(v) * Math.abs(v) ** 1.7 * 1700);
  }
  const mat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
    vertexShader: `uniform float uTime; uniform sampler2D uNoise; varying vec3 vW; varying float vH, vFogDepth;
float puff(vec2 q) { vec2 m = vec2(uTime * 0.00022, uTime * 0.00012); float a = texture2D(uNoise, q * 0.0021 + m).b, b = texture2D(uNoise, q.yx * 0.0056 - m * 1.7).b; return a * 0.62 + b * 0.38; }
void main() { vec4 w = modelMatrix * vec4(position, 1.0); float h = puff(w.xz); vH = h; w.y += (h - 0.5) * 34.0; vW = w.xyz; vec4 mv = viewMatrix * w; vFogDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uTime; uniform sampler2D uNoise; uniform vec3 cLit, cDark, cFog, uSun; uniform float fogNear, fogFar; varying vec3 vW; varying float vH, vFogDepth;
vec2 hash(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
// Copetes redondos: la bola más alta de las que hay alrededor. xy = hacia dónde mira, z = alto
vec3 billow(vec2 q) {
  vec2 g = floor(q); vec3 best = vec3(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 k = g + vec2(float(i), float(j)), h = hash(k);
    float r = 0.62 + 0.40 * h.x; vec2 d = (q - k - 0.5 - 0.62 * (h - 0.5)) / r; float y = 1.0 - dot(d, d);
    if (y > 0.0 && sqrt(y) * r > best.z) best = vec3(d, sqrt(y) * r);
  }
  return best;
}
void main() {
  vec2 q = vW.xz + vec2(uTime * 0.5, uTime * 0.3);
  vec2 bend = (vec2(texture2D(uNoise, q * 0.0016).b, texture2D(uNoise, q.yx * 0.0016 + 0.4).b) - 0.5) * 52.0;
  vec3 A = billow((q + bend) / 64.0);
  ${low ? 'vec3 B = vec3(0.0, 0.0, 0.5);' : 'vec3 B = billow((q + bend * 0.7) / 23.0);'}
  vec3 n = normalize(vec3(A.x + 0.55 * B.x, 0.55 + 0.5 * A.z, A.y + 0.55 * B.y));
  float lit = dot(n, uSun) * 0.62 + A.z * 0.34 + B.z * 0.20 + (vH - 0.5) * 0.9 - ${tone.cut.toFixed(2)};
  float far = 1.0 - smoothstep(260.0, 900.0, vFogDepth);
  vec3 mid = mix(cDark, cLit, 0.60);
  vec3 c = mix(mix(cDark, mid, 0.35), mid, smoothstep(0.16, 0.34, lit));
  c = mix(c, cLit, smoothstep(0.50, 0.66, lit));
  c = mix(mix(cDark, cLit, 0.72), c, 0.25 + 0.75 * far);
  gl_FragColor = vec4(mix(c, cFog, 0.92 * smoothstep(fogNear, fogFar, vFogDepth)), 1.0);
  #include <colorspace_fragment>
}`,
  });
  Object.assign(mat.uniforms, { uTime: air.time, uNoise: { value: kit.foam }, cLit: { value: tone.lit }, cDark: { value: tone.dark }, cFog: { value: tone.fog }, uSun: { value: SUN } });
  const m = new THREE.Mesh(g, mat);
  m.position.set(hole.x0 + hole.nx / 2, 2, hole.z0 + hole.nz / 2);
  m.name = 'nubes';
  m.userData.noInk = true;
  return m;
}
