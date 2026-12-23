import * as THREE from 'three';
import { quality } from './quality';

// Cielo de Bahía Coral (M-00): mediodía celeste con sol, cúmulos grandes de dos tonos e islas lejanas. Un solo domo.
// Es transparente a propósito: así el pase de tinta no lo contornea.

const VERT = /* glsl */ `
varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSun;
uniform vec3 uHaze;
uniform vec4 uTint;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mod(i.x, per), b = mod(i.x + 1.0, per);
  return mix(mix(hash(vec2(a, i.y)), hash(vec2(b, i.y)), f.x), mix(hash(vec2(a, i.y + 1.0)), hash(vec2(b, i.y + 1.0)), f.x), f.y);
}
// Copos redondos: 1 en el centro de cada uno.
float puffs(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  float m = 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(float(x), float(y));
    float h = hash(vec2(mod(i.x + c.x, per), i.y + c.y));
    vec2 o = c + 0.5 + 0.36 * vec2(cos(h * 6.283), sin(h * 6.283)) - f;
    m = min(m, dot(o, o) / (0.6 + 0.6 * hash(vec2(h, 3.0))));
  }
  return 1.0 - sqrt(m);
}
// Cúmulos: torres con base plana sobre el horizonte. q = (vuelta 0..1, altura).
float cumulus(vec2 q) {
  float tower = 0.04 + 0.27 * pow(vnoise(vec2(q.x * 9.0, 1.0), 9.0), 1.6) + 0.08 * vnoise(vec2(q.x * 23.0, 4.0), 23.0);
  float s = (tower - (q.y - 0.045)) * 5.0;
  float hold = smoothstep(-0.12, 0.16, s); // sin copos sueltos en el aire
  s += 0.95 * hold * (puffs(vec2(q.x * 34.0, q.y * 6.5), 34.0) - 0.45);
#if DETAIL > 0
  s += 0.42 * hold * (puffs(vec2(q.x * 88.0, q.y * 17.0), 88.0) - 0.45);
#endif
  return min(s - 0.10 * (1.0 - hold), (q.y - 0.045) * 26.0);
}
float isles(float a, float seed, float n, float h) {
  float x = a * n, i = floor(x), f = fract(x);
  float r = hash(vec2(mod(i, n), seed));
  float w = 0.18 + 0.28 * hash(vec2(i, seed + 2.0));
  float t = clamp(1.0 - abs(f - 0.5) / w, 0.0, 1.0);
  return step(0.45, r) * h * r * (pow(t, 0.75) * (0.8 + 0.2 * sin(f * 40.0 + r * 30.0)) + 0.12 * t);
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 haze = pow(uHaze, vec3(1.0 / 2.2));
  vec3 col = mix(haze, vec3(0.42, 0.79, 0.97), smoothstep(0.0, 0.16, h));
  col = mix(col, vec3(0.13, 0.52, 0.93), smoothstep(0.1, 0.55, h));
  col = mix(col, vec3(0.05, 0.33, 0.8), smoothstep(0.5, 1.0, h));
  float sd = max(dot(d, uSun), 0.0);
  col += vec3(1.0, 0.9, 0.6) * (pow(sd, 14.0) * 0.28 + pow(sd, 120.0) * 0.5);
  // Rayos anchos del sol, apenas.
  float a = atan(d.x, d.z + 1e-5) / 6.28318 + 0.5;
  vec2 q = vec2(a + uTime * 0.0004, h);
  // Velos altos.
  float veil = smoothstep(0.55, 0.75, vnoise(vec2(a * 14.0 + uTime * 0.004, h * 13.0), 14.0)) * smoothstep(0.3, 0.45, h) * (1.0 - smoothstep(0.6, 0.85, h));
  col = mix(col, vec3(0.93, 0.98, 1.0), veil * 0.4);
  float e = cumulus(q);
  float aa = clamp(fwidth(e), 0.004, 0.06);
  float body = smoothstep(-aa, aa, e);
  float side = dot(normalize(vec2(uSun.z, -uSun.x)), normalize(d.xz));
  float lit = smoothstep(-aa, aa, e - cumulus(q + vec2(-side * 0.012, 0.045)) + 0.02);
  float core = smoothstep(0.35, 0.95, e);
  vec3 cloud = mix(vec3(0.70, 0.85, 0.97), vec3(1.0, 0.995, 0.97), max(lit, 1.0 - core));
  cloud = mix(haze, cloud, smoothstep(0.02, 0.14, h));
  col = mix(col, cloud, body * step(0.0, h));
  float line = smoothstep(-0.05 - aa, -0.05, e) * (1.0 - smoothstep(-aa, aa, e)); // borde fino de cómic
  col = mix(col, col * vec3(0.62, 0.78, 0.92), line * 0.45 * smoothstep(0.03, 0.1, h));
  float disc = smoothstep(0.9983, 0.9988, sd);
  col = mix(col, vec3(1.0, 0.99, 0.9), disc);
  // Islas en dos planos.
  float hh = max(h, -0.02);
  float p = clamp(fwidth(h), 0.0005, 0.01);
  float i1 = isles(a + 0.07, 5.0, 17.0, 0.085);
  col = mix(col, mix(haze, vec3(0.32, 0.6, 0.78), 0.55), (1.0 - smoothstep(i1 - p, i1 + p, hh)) * step(0.001, i1));
#if DETAIL > 0
  float i2 = isles(a + 0.31, 11.0, 11.0, 0.06);
  col = mix(col, mix(vec3(0.16, 0.52, 0.5), haze, 0.25 + 0.4 * (1.0 - hh / 0.06)), (1.0 - smoothstep(i2 - p, i2 + p, hh)) * step(0.001, i2));
#endif
  // Aire teñido (cráter de la Isla Volcán): más espeso cerca del horizonte.
  col = mix(col, uTint.rgb * (0.55 + 0.6 * dot(col, vec3(0.3, 0.5, 0.2))), uTint.a * (1.0 - 0.45 * smoothstep(0.1, 0.8, h)));
  vec3 lin = pow(clamp(col, 0.0, 1.0), vec3(2.2));
  gl_FragColor = vec4(lin * (1.0 + disc * 2.5 + body * lit * 0.05), 1.0);
  #include <colorspace_fragment>
}`;

export function createBahiaSky(sun: THREE.Vector3, haze: THREE.Color): { mesh: THREE.Mesh; update(time: number, x: number, z: number): void; tint(color: THREE.Color, amount: number): void } {
  const low = quality.level === 'low';
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uSun: { value: sun.clone().normalize() }, uHaze: { value: haze.clone() }, uTint: { value: new THREE.Vector4(0, 0, 0, 0) } },
    defines: { DETAIL: low ? 0 : 1 },
  });
  const mesh = Object.assign(new THREE.Mesh(new THREE.SphereGeometry(3000, low ? 24 : 40, low ? 12 : 20), mat), { name: 'sky', renderOrder: -10 });
  mesh.frustumCulled = false;
  return {
    mesh,
    tint(color, amount): void {
      (mat.uniforms.uTint.value as THREE.Vector4).set(color.r, color.g, color.b, amount);
    },
    update(time, x, z): void {
      mat.uniforms.uTime.value = time;
      mesh.position.set(x, 0, z);
    },
  };
}
