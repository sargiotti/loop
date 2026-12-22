import * as THREE from 'three';
import { quality } from './quality';

// Cielo de Kuro City (K-03): noche violeta con luna, reflectores que barren y tres capas de ciudad lejana con ventanas.
// Un solo domo sin geometría extra. Es transparente a propósito: así el pase de tinta no lo contornea.

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uMoon;
uniform vec3 uHaze;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Capa de edificios: n manzanas en la vuelta, alto máximo h. Devuelve color y cobertura.
vec4 city(float a, float y, float n, float h, float seed, vec3 wall) {
  float x = a * n;
  float id = floor(x), f = fract(x);
  float r = hash(vec2(id, seed));
  float top = h * (0.35 + 0.65 * r * r);
  float w = 0.5 * (0.62 + 0.38 * hash(vec2(id, seed + 3.0)));
  float px = max(fwidth(y), 1e-4);
  float in1 = step(abs(f - 0.5), w) * (1.0 - smoothstep(top - px, top + px, y));
  float low = 1.0 - smoothstep(h * 0.22 - px, h * 0.22 + px, y); // manzana baja continua
  float cover = max(in1, low);
  vec2 g = vec2(f * 9.0, y / h * 34.0);
  vec2 c = floor(g), e = fract(g);
  float lit = step(0.78, hash(c + vec2(id * 7.0, seed))) * step(0.2, e.x) * step(e.x, 0.8) * step(0.3, e.y) * step(e.y, 0.75) * in1;
  float t = hash(c + vec2(seed, id));
  vec3 win = t < 0.6 ? vec3(1.0, 0.82, 0.42) : (t < 0.8 ? vec3(0.2, 0.9, 1.0) : vec3(1.0, 0.25, 0.65));
  float sign = step(0.72, hash(vec2(id, seed + 9.0))) * step(abs(f - 0.5 + w * 0.5), 0.05) * step(top * 0.45, y) * step(y, top * 0.85);
  vec3 sc = hash(vec2(id, seed + 5.0)) < 0.5 ? vec3(1.0, 0.18, 0.6) : vec3(0.1, 0.9, 0.95);
  return vec4(mix(mix(wall, win, lit * 0.75), sc, sign * 0.85), cover);
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 haze = pow(uHaze, vec3(1.0 / 2.2));
  vec3 col = mix(haze, vec3(0.27, 0.13, 0.5), smoothstep(0.0, 0.22, h));
  col = mix(col, vec3(0.105, 0.06, 0.25), smoothstep(0.15, 0.75, h));
  float a = atan(d.x, d.z + 1e-5) / 6.28318 + 0.5;
  // Resplandor rosado de la ciudad.
  col += vec3(0.42, 0.08, 0.3) * exp(-max(h, 0.0) * 9.0) * (0.45 + 0.25 * sin(a * 12.566));
  // Estrellas grandes y pocas, de cómic.
  vec2 sg = vec2(a * 160.0, h * 60.0);
  vec2 si = floor(sg);
  float star = step(0.975, hash(si)) * step(length(fract(sg) - 0.5), 0.09 + 0.07 * hash(si + 4.0));
  col += star * 0.55 * smoothstep(0.25, 0.5, h);
  // Luna con dos manchas y halo.
  float md = dot(d, uMoon);
  float disc = smoothstep(0.9957, 0.9961, md);
  vec3 off = d - uMoon;
  float spots = step(length(off - vec3(0.022, 0.022, 0.0)), 0.022) + step(length(off + vec3(0.033, 0.015, 0.0)), 0.013);
  col += vec3(0.5, 0.36, 0.8) * pow(max(md, 0.0), 60.0) * 0.45;
  col = mix(col, vec3(0.98, 0.92, 0.86) - 0.13 * min(spots, 1.0), disc);
  // Reflectores: conos finos que salen del horizonte y se mecen.
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float base = 0.13 + fi * 0.24;
    float lean = 0.10 * sin(uTime * (0.16 + 0.03 * fi) + fi * 2.1);
    float da = fract(a - base - lean * h + 0.5) - 0.5;
    float wide = 0.0035 + 0.016 * h;
    col += vec3(0.5, 0.42, 0.75) * smoothstep(wide, wide * 0.55, abs(da)) * (1.0 - smoothstep(0.1, 0.75, h)) * step(0.0, h) * 0.32;
  }
  vec4 c = city(a, h + 0.02, 64.0, 0.17, 3.0, mix(haze, vec3(0.2, 0.12, 0.38), 0.35));
  col = mix(col, c.rgb, c.a * 0.8);
#if LAYERS > 1
  c = city(a + 0.013, h + 0.03, 46.0, 0.13, 11.0, mix(haze, vec3(0.13, 0.08, 0.28), 0.6));
  col = mix(col, c.rgb, c.a * 0.92);
#endif
  gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(2.2)), 1.0);
  #include <colorspace_fragment>
}`;

export interface KuroSky {
  mesh: THREE.Mesh;
  update(time: number, x: number, z: number): void;
}

export function createKuroSky(moon: THREE.Vector3, haze: THREE.Color): KuroSky {
  const low = quality.level === 'low';
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uMoon: { value: moon.clone().normalize() }, uHaze: { value: haze.clone() } },
    defines: { LAYERS: low ? 1 : 2 },
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(3000, low ? 24 : 40, low ? 12 : 20), mat);
  mesh.name = 'sky';
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return {
    mesh,
    update(time, x, z): void {
      mat.uniforms.uTime.value = time;
      mesh.position.set(x, 0, z);
    },
  };
}
