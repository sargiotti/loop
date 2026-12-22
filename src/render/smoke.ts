import * as THREE from 'three';

// Humo de las chimeneas: una columna continua por boca, dibujada como las nubes del cielo (dos tonos planos, borde
// entintado de volutas). Cada columna es una tira que sigue al viento y mira a la cámara; todas van en un solo draw call.

const SEGMENTS = 16;

const VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform float uTime;
uniform vec3 uRise; // corrimiento por el viento, altura y vaivén (m)
attribute vec2 aStrip; // lado (-1..1) y altura (0..1)
attribute vec2 aSmoke; // radio de la boca y fase
varying vec2 vStrip;
varying float vHalf;
varying float vPhase;
vec3 axis(float t) {
  vec3 c = position;
  c.x += uRise.x * pow(t, 1.4) + sin(t * 5.0 - uTime * 0.35 + aSmoke.y) * uRise.z * t;
  c.y += uRise.y * t;
  c.z += uRise.x * 0.25 * pow(t, 1.4) + cos(t * 4.0 - uTime * 0.3 + aSmoke.y) * uRise.z * 0.83 * t;
  return c;
}
void main() {
  float t = aStrip.y;
  vec3 c = axis(t);
  vec3 side = normalize(cross(axis(t + 0.02) - axis(max(0.0, t - 0.02)), cameraPosition - c));
  vHalf = aSmoke.x * (1.0 + 2.6 * pow(t, 0.8));
  vStrip = vec2(aStrip.x, t);
  vPhase = aSmoke.y;
  vec4 mvPosition = viewMatrix * vec4(c + side * aStrip.x * vHalf, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uTime;
uniform vec3 uDark;
uniform vec3 uLight;
uniform float uAlpha;
varying vec2 vStrip;
varying float vHalf;
varying float vPhase;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
// Perfil de volutas a lo largo de un borde: arcos de alto distinto que se tocan en punta, subiendo con el humo.
float puffs(float s) {
  float i = floor(s);
  float f = fract(s) * 2.0 - 1.0;
  return sqrt(1.0 - f * f) * (0.55 + 0.45 * hash(i));
}
void main() {
  float t = vStrip.y;
  float u = vStrip.x;
  float s = log(1.0 + 5.0 * t) * 4.2 - uTime * 0.22 + vPhase * 3.0; // volutas más grandes cuanto más ancha es la columna
  float right = step(0.0, u);
  float border = 0.6 + 0.4 * puffs(s + right * 0.47 + right * 40.0);
  // Arriba se deshace: el borde se cierra sobre el eje.
  border *= 1.0 - smoothstep(0.55, 1.0, t) * 1.05;
  float edge = (border - abs(u)) * vHalf;
  float px = fwidth(edge);
  float a = smoothstep(0.0, px, edge);
  if (a <= 0.0) discard;
  // Dos tonos: claro del lado del sol, con su propio borde de volutas.
  float lit = step(u, -0.12 + 0.5 * puffs(s * 0.8 + 11.0) - 0.3);
  vec3 col = mix(uDark, uLight, lit);
  col = mix(uDark * 0.6, col, smoothstep(px * 1.6, px * 2.6, edge));
  gl_FragColor = vec4(pow(col, vec3(2.2)), a * uAlpha * (1.0 - smoothstep(0.8, 1.0, t)));
  #include <fog_fragment>
  #include <colorspace_fragment>
}`;

export interface SmokeSource { x: number; y: number; z: number; r: number } // boca de la chimenea

export interface SmokeStyle { rise: [number, number, number]; dark: [number, number, number]; light: [number, number, number]; alpha: number }
const CHIMNEY: SmokeStyle = { rise: [52, 46, 3], dark: [0.17, 0.145, 0.125], light: [0.38, 0.27, 0.18], alpha: 0.94 };

export function createSmoke(sources: SmokeSource[], style = CHIMNEY): { mesh: THREE.Mesh; update(time: number): void } {
  const pos: number[] = [];
  const strip: number[] = [];
  const smoke: number[] = [];
  const nor: number[] = []; // el pase de normales no lo dibuja, pero toda malla lleva normales
  const idx: number[] = [];
  sources.forEach((q, k) => {
    for (let i = 0; i <= SEGMENTS; i++) {
      const o = pos.length / 3;
      for (const side of [-1, 1]) {
        pos.push(q.x, q.y, q.z);
        nor.push(0, 1, 0);
        strip.push(side, i / SEGMENTS);
        smoke.push(q.r, k * 1.7);
      }
      if (i < SEGMENTS) idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('aStrip', new THREE.Float32BufferAttribute(strip, 2));
  geo.setAttribute('aSmoke', new THREE.Float32BufferAttribute(smoke, 2));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: { value: 0 }, uRise: { value: new THREE.Vector3(...style.rise) }, uDark: { value: new THREE.Vector3(...style.dark) }, uLight: { value: new THREE.Vector3(...style.light) }, uAlpha: { value: style.alpha } },
    fog: true,
    transparent: true, // el pase de tinta no lo dibuja: el borde lo pone el shader
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; // el shader mueve los vértices
  mesh.name = 'smoke';
  return {
    mesh,
    update(time: number): void {
      mat.uniforms.uTime.value = time;
    },
  };
}
