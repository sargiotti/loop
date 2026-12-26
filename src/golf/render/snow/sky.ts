// Cielo de la noche en la cumbre: degradé con el horizonte rosado, estrellas, la luna (o el sol que sale) y la aurora, que también se refleja en el hielo.
import * as THREE from 'three';
import { air, MOVE } from '../beach/kit';
import { auroraPower, night } from './light';

// Cortinas de luz: cada una sigue una línea que ondula por el horizonte, nítida abajo y deshecha hacia arriba. `foam.b` es ruido suave.
export const AURORA = /* glsl */ `
vec3 aurora(vec3 d, float t, sampler2D noise) {
  float a = atan(d.x, -d.z), e = d.y;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float base = 0.15 + 0.115 * k + 0.075 * sin(a * 2.0 + k * 2.1 + t * 0.035) + 0.036 * sin(a * 5.0 - k * 1.3 - t * 0.05);
    float tall = 0.20 + 0.05 * k + 0.07 * sin(a * 3.0 + k);
    float y = (e - base) / tall;
    if (y < -0.12 || y > 1.4) continue;
    float u = a / 6.2831853;
    float ray = texture2D(noise, vec2(u * 9.0 + k * 0.37 + t * 0.0016, 0.13 + k * 0.21)).b * 0.55 + texture2D(noise, vec2(u * 31.0 - t * 0.0022, 0.61 + k * 0.17)).b * 0.45;
    ray = smoothstep(0.30, 0.66, ray);
    float body = smoothstep(-0.10, 0.05, y) * exp(-max(y, 0.0) * (3.4 - 1.9 * ray)) * smoothstep(1.4, 0.7, y);
    float part = 0.35 + 0.65 * smoothstep(0.32, 0.62, texture2D(noise, vec2(u * 3.0 + k * 0.29 + t * 0.0008, 0.4)).b);
    vec3 c = mix(mix(vec3(0.16, 0.95, 0.62), vec3(0.20, 0.72, 1.0), smoothstep(0.05, 0.45, y)), vec3(0.62, 0.36, 1.0), smoothstep(0.35, 0.95, y));
    sum += c * body * part * (0.45 + 0.75 * ray) * (1.0 - 0.22 * k);
  }
  return sum;
}`;

export function snowSky(hour: number, sunTurn: number, noise: THREE.Texture): THREE.Mesh {
  const a = (sunTurn * Math.PI) / 180;
  const el = 0.36 - 0.3 * Math.max(0, hour - 0.6) / 0.4; // la luna alta; al final, el sol recién asoma
  const flat = Math.sqrt(1 - el * el);
  const names = ['zenith', 'high', 'low', 'horizon', 'sun'] as const;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTime: air.time, uNoise: { value: noise }, uSun: { value: new THREE.Vector3(-Math.sin(a) * flat, el, -Math.cos(a) * flat) }, uHour: { value: hour }, uAurora: { value: auroraPower(hour) },
      ...Object.fromEntries(names.map((k) => [`c_${k}`, { value: night(k, hour) }])),
    },
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vD; uniform sampler2D uNoise; uniform float uTime, uHour, uAurora; uniform vec3 uSun, ${names.map((k) => `c_${k}`).join(', ')};
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
${AURORA}
float stars(vec2 q, float share) {
  vec2 id = floor(q); float r = hash(id);
  vec2 off = 0.6 * vec2(fract(r * 13.0) - 0.5, fract(r * 29.0) - 0.5);
  float s = smoothstep(0.05 + 0.13 * fract(r * 71.0), 0.0, length(fract(q) - 0.5 - off));
  return s * step(share, hash(id + 7.0)) * (0.65 + 0.35 * sin(uTime * (0.8 + r) * ${MOVE.toFixed(1)} + r * 40.0));
}
void main() {
  vec3 d = normalize(vD);
  float h = sqrt(max(d.y, 0.0));
  float toSun = dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z))) * 0.5 + 0.5;
  float dawn = smoothstep(0.72, 1.0, uHour);
  float lift = mix(1.0, mix(0.7, 1.3, toSun), dawn);
  vec3 c = mix(c_horizon, c_low, smoothstep(0.03, 0.30 * lift, h));
  c = mix(c, c_high, smoothstep(0.22 * lift, 0.58 * lift, h));
  c = mix(c, c_zenith, smoothstep(0.48 * lift, 0.95, h));
  vec2 q = vec2(atan(d.x, d.z) * 46.0 * sqrt(1.0 - d.y * d.y * 0.8), asin(clamp(d.y, -1.0, 1.0)) * 58.0);
  c += vec3(0.95, 0.97, 1.0) * (stars(q, 0.80) + 0.6 * stars(q * 1.9 + 31.0, 0.80)) * smoothstep(0.22, 0.6, h) * (1.0 - dawn);
  float near = acos(clamp(dot(d, uSun), -1.0, 1.0));
  c += aurora(d, uTime * ${MOVE.toFixed(1)}, uNoise) * uAurora * 0.85;
  // Luna: disco claro con dos manchas; al amanecer, el sol
  c += c_sun * mix(0.16 * exp(-near * 7.0) + 0.10 * exp(-near * 22.0), 0.40 * exp(-near * 3.2) + 0.30 * exp(-near * 9.0), dawn);
  float disc = 1.0 - smoothstep(0.044, 0.047, near);
  vec2 f = vec2(dot(d - uSun, normalize(cross(vec3(0.0, 1.0, 0.0), uSun))), d.y - uSun.y) / 0.045;
  float spot = max(1.0 - smoothstep(0.24, 0.30, length(f - vec2(-0.28, 0.22))), max(1.0 - smoothstep(0.15, 0.20, length(f - vec2(0.36, -0.20))), 1.0 - smoothstep(0.10, 0.15, length(f - vec2(-0.05, -0.50)))));
  c = mix(c, mix(vec3(1.12, 1.12, 1.18) - spot * 0.16 * vec3(1.2, 1.0, 0.5), c_sun * 1.8, dawn), disc);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2400, 32, 24), mat);
  sky.renderOrder = 1;
  sky.frustumCulled = false;
  sky.userData.noInk = true;
  return sky;
}
