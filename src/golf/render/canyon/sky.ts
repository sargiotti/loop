// Cielo del atardecer: degradé que se enciende del lado del sol, el disco, nubes pintadas que toman el color de la hora y las primeras estrellas.
import * as THREE from 'three';
import { air, shared } from '../beach/kit';
import { hour } from './light';

let clouds: THREE.Texture | null = null;
// `tone`: los colores de otra Pista; `stars`: cuánto asoman; `lift`: a qué altura está el disco, en radianes.
export function canyonSky(dusk: number, sunTurn: number, { tone = hour, stars = dusk, lift = 0.13 - 0.1 * dusk } = {}): THREE.Mesh {
  if (!clouds) {
    clouds = shared(new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}models/golf/nubes.webp`));
    clouds.wrapS = THREE.RepeatWrapping;
    clouds.generateMipmaps = false;
    clouds.minFilter = THREE.LinearFilter;
  }
  const a = (sunTurn * Math.PI) / 180;
  const [el, flat] = [Math.sin(lift), Math.cos(lift)]; // el disco se ve más abajo que de donde viene la luz
  const u = {
    uClouds: { value: clouds }, uTime: air.time, uSun: { value: new THREE.Vector3(-Math.sin(a) * flat, el, -Math.cos(a) * flat) }, uDusk: { value: stars },
    ...Object.fromEntries((['zenith', 'high', 'low', 'horizon', 'sun', 'cloudLit', 'cloudMid', 'cloudDark'] as const).map((k) => [`c_${k}`, { value: tone(k, dusk) }])),
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: u,
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vD; uniform sampler2D uClouds; uniform float uTime, uDusk; uniform vec3 uSun;
uniform vec3 c_zenith, c_high, c_low, c_horizon, c_sun, c_cloudLit, c_cloudMid, c_cloudDark;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 d = normalize(vD);
  float up = max(d.y, 0.0);
  float toSun = dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z))) * 0.5 + 0.5; // 1 del lado del sol
  float h = sqrt(up);
  // Del lado del sol el amarillo sube más; del otro, el violeta baja casi hasta el horizonte.
  float lift = mix(0.72, 1.22, toSun);
  vec3 c = mix(c_horizon, c_low, smoothstep(0.02, 0.26 * lift, h));
  c = mix(c, c_high, smoothstep(0.20 * lift, 0.52 * lift, h));
  c = mix(c, c_zenith, smoothstep(0.44 * lift, 0.92, h));
  c = mix(c, mix(c_low, c_high, 0.35), (1.0 - toSun) * 0.5 * (1.0 - smoothstep(0.0, 0.4, h)));
  float near = acos(clamp(dot(d, uSun), -1.0, 1.0));
  c += c_sun * (0.42 * exp(-near * 3.2) + 0.34 * exp(-near * 9.0)) * mix(1.0, 0.6, uDusk);
  c = mix(c, c_sun * 1.75, 1.0 - smoothstep(0.066, 0.071, near));
  // Estrellas: pocas, arriba, recién cuando oscurece
  vec2 q = vec2(atan(d.x, d.z) * 60.0, asin(d.y) * 60.0), cellAt = floor(q);
  float r = hash(cellAt), star = smoothstep(0.10 * fract(r * 71.0) + 0.05, 0.0, length(fract(q) - 0.5 - 0.3 * vec2(fract(r * 13.0) - 0.5, fract(r * 29.0) - 0.5)));
  c += vec3(1.0, 0.95, 0.9) * star * step(0.86, r) * smoothstep(0.55, 1.0, uDusk) * smoothstep(0.3, 0.7, h) * (0.6 + 0.4 * sin(uTime * 1.3 + r * 40.0));
  vec2 uv = vec2(atan(d.x, d.z) / 3.14159265 + uTime * 0.00035, sqrt(asin(clamp(up, 0.0, 1.0)) / 1.5707963));
  vec4 k = texture2D(uClouds, uv);
  float lit = k.r * mix(0.80, 1.0, toSun) - 0.16 * (1.0 - smoothstep(0.10, 0.34, h));
  vec3 cloud = mix(c_cloudDark, c_cloudMid, smoothstep(0.0, 0.5, lit));
  cloud = mix(cloud, c_cloudLit, smoothstep(0.55, 0.95, lit));
  cloud = mix(cloud, mix(c_cloudLit, c_sun, 0.5) * 1.1, 0.5 * toSun * toSun * toSun * smoothstep(0.7, 1.0, lit));
  cloud = mix(cloud, mix(c_low, c_horizon, 0.4), k.b * 0.8); // las de lejos se funden
  c = mix(c, cloud, k.g * 0.94);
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
