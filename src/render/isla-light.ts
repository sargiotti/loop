import * as THREE from 'three';
import mundo from '../tracks/isla-mundo.json';
import type { Track } from '../sim/track';

// Luz de la isla (I-01). La roca trae horneado, por vértice, cuánto cielo ve y cuánta luz de cristales recibe (tools/isla/mundo.py);
// las piezas sueltas y la calzada toman la del punto de la Pista más cercano. El sol directo sí proyecta sombra en vivo.

export const SUN = new THREE.Vector3(0.5, 0.74, 0.34).normalize(); // hacia el sol
export const isla = {
  time: { value: 0 },
  sky: { value: new THREE.Color(0.62, 0.8, 0.98) }, // relleno desde arriba
  bounce: { value: new THREE.Color(0.5, 0.4, 0.27) }, // rebote cálido desde abajo
  dark: { value: new THREE.Color(0.02, 0.035, 0.07) }, // lo que queda adentro de la cueva
  sea: { value: 0 }, // 1: la cámara está bajo el mar
};

// `bake`: rgb = luz de cristales (raíz, sobre 2) y a = cielo visible (raíz). Por vértice o por instancia.
export const LIT_VERT = 'attribute vec4 bake;\nvarying vec4 vBake;\nvarying vec3 vWP;\nvarying vec3 vWN;\n';
export const LIT_VERT_MAIN = /* glsl */ `
#include <project_vertex>
vBake = bake;
{
  vec4 q = vec4(transformed, 1.0);
  vec3 qn = objectNormal;
#ifdef USE_INSTANCING
  q = instanceMatrix * q;
  qn = mat3(instanceMatrix) * qn;
#endif
  vWP = (modelMatrix * q).xyz;
  vWN = normalize(mat3(modelMatrix) * qn);
}`;
export const LIT_FRAG = /* glsl */ `
varying vec4 vBake;
varying vec3 vWP;
varying vec3 vWN;
uniform vec3 uSky, uBounce, uDark;
uniform float uTime, uSea;
float iHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float iNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(iHash(i), iHash(i + vec2(1.0, 0.0)), f.x), mix(iHash(i + vec2(0.0, 1.0)), iHash(i + 1.0), f.x), f.y);
}
`;
export const LIT_FRAG_MAIN = /* glsl */ `
#include <aomap_fragment>
{
  vec3 wn = normalize(vWN) * (gl_FrontFacing ? 1.0 : FLIP);
  float open = vBake.a * vBake.a;
  open *= smoothstep(0.0, 0.22, open) * 0.6 + 0.4;
  vec3 glow = vBake.rgb * vBake.rgb * 2.0;
  float band = smoothstep(0.03, 0.05, open) * 0.35 + 0.65; // el borde de la luz de afuera, en escalón de cómic
  vec3 fill = mix(uBounce, uSky, 0.5 + 0.5 * wn.y) * open * band * 0.92 + uDark * (0.7 + 0.3 * wn.y) + glow * glow * 0.55 + glow * 0.18;
  reflectedLight.indirectDiffuse = diffuseColor.rgb * fill;
  reflectedLight.directDiffuse *= smoothstep(0.004, 0.05, open);
  // Bajo el mar: el rojo se pierde con la hondura y el sol baja en redes de luz.
  float deep = clamp((WATER - vWP.y) / 14.0, 0.0, 1.0) * uSea;
  if (deep > 0.0) {
    vec2 q = vWP.xz * 0.23 + wn.xz * 0.8;
    float net = abs(iNoise(q + uTime * 0.22) - iNoise(q * 1.13 + 7.0 - uTime * 0.19)) + 0.6 * abs(iNoise(q * 2.1 - uTime * 0.3) - iNoise(q * 2.3 + 3.0 + uTime * 0.26));
    float lit = smoothstep(0.13, 0.03, net) * max(wn.y, 0.0) * smoothstep(0.02, 0.2, open);
    reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.35, 0.95, 0.90) * lit * 1.1;
    vec3 tint = mix(vec3(1.0), vec3(0.30, 0.86, 0.98), min(1.0, deep * 1.3));
    reflectedLight.indirectDiffuse *= tint; reflectedLight.directDiffuse *= tint * mix(1.0, 0.45, deep);
  }
}`;

type Shader = { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> };
// Material toon con esta luz. `color`: GLSL que cambia `diffuseColor.rgb`; `pars`, lo que necesita antes de main; `glow`, luz propia al final.
export function litMaterial(key: string, opts: THREE.MeshToonMaterialParameters, o: { vert?: string; vertMain?: string; pars?: string; color?: string; glow?: string; flip?: boolean; uniforms?: Record<string, THREE.IUniform> } = {}): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({ gradientMap: ramp(), ...opts });
  mat.onBeforeCompile = (sh: Shader) => {
    Object.assign(sh.uniforms, { uTime: isla.time, uSky: isla.sky, uBounce: isla.bounce, uDark: isla.dark, uSea: isla.sea }, o.uniforms);
    sh.vertexShader = LIT_VERT + (o.vert ?? '') + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vertMain ?? ''}`).replace('#include <project_vertex>', LIT_VERT_MAIN);
    sh.fragmentShader = `#define FLIP ${o.flip === false ? '1.0' : '-1.0'}\n#define WATER ${mundo.water.toFixed(2)}\n` + LIT_FRAG + (o.pars ?? '') + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>\n${o.color ?? ''}`)
      .replace('#include <aomap_fragment>', LIT_FRAG_MAIN)
      .replace('#include <opaque_fragment>', `${o.glow ?? ''}\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `isla-${key}`;
  return mat;
}
let steps: THREE.DataTexture | null = null;
function ramp(): THREE.DataTexture {
  if (!steps) {
    steps = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat);
    steps.needsUpdate = true;
  }
  return steps;
}

// Luz horneada a lo largo de cada camino: [cielo, r, g, b] sin comprimir, un punto cada 4 muestras.
const PROBES = mundo.probes as number[][][];
export function probeAt(track: Track, s: number, out: number[] = [], branch = 0): number[] {
  const list = PROBES[branch];
  const br = track.branches[branch];
  const u = br.closed ? ((((s / br.length) % 1) + 1) % 1) * list.length : Math.max(0, Math.min(0.9999, s / br.length)) * (list.length - 1);
  const i = Math.floor(u) % list.length;
  const j = (i + 1) % list.length;
  for (let k = 0; k < 4; k++) out[k] = list[i][k] + (list[j][k] - list[i][k]) * (u - Math.floor(u));
  return out;
}
export const packBake = (p: number[]): [number, number, number, number] => [Math.sqrt(p[1] / 2), Math.sqrt(p[2] / 2), Math.sqrt(p[3] / 2), Math.sqrt(p[0])];
// Punto de la Pista más cercano, en cualquiera de los caminos.
export function nearest(track: Track, x: number, y: number, z: number): { branch: number; i: number; s: number } {
  const best = { branch: 0, i: 0, s: 0 };
  let bd = Infinity;
  track.branches.forEach((br, b) => {
    for (let i = 0; i < br.samples.length; i += 4) {
      const m = br.samples[i];
      const d = (m.x - x) ** 2 + (m.z - z) ** 2 + (m.y - y) ** 2;
      if (d < bd) (bd = d), (best.branch = b), (best.i = i), (best.s = m.s);
    }
  });
  return best;
}
// Luz de un punto cualquiera: promedio de los puntos cercanos de la Pista (suave a lo largo y entre caminos que se juntan).
export function createLightField(track: Track): (x: number, y: number, z: number) => number[] {
  const CELL = 12;
  const cells = new Map<string, { x: number; y: number; z: number; p: number[] }[]>();
  track.branches.forEach((br, b) => PROBES[b].forEach((p, k) => {
    const m = br.samples[Math.min(br.samples.length - 1, k * 4)];
    const key = `${Math.floor(m.x / CELL)},${Math.floor(m.z / CELL)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push({ x: m.x, y: m.y + 1.4, z: m.z, p });
  }));
  const seen = new Map<string, number[]>();
  return (x, y, z) => {
    const id = `${Math.round(x)},${Math.round(y / 2)},${Math.round(z)}`;
    const had = seen.get(id);
    if (had) return had;
    const [cx, cz] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    const out = [0, 0, 0, 0];
    let sum = 0;
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) for (const q of cells.get(`${i},${j}`) ?? []) {
      const w = Math.exp(-((q.x - x) ** 2 + (q.z - z) ** 2 + 5 * (q.y - y) ** 2) / 60) + 1e-12;
      sum += w;
      for (let k = 0; k < 4; k++) out[k] += q.p[k] * w;
    }
    const r = sum > 0 ? out.map((v) => v / sum) : probeAt(track, nearest(track, x, y, z).s, [], nearest(track, x, y, z).branch);
    seen.set(id, r);
    return r;
  };
}

const textures = new THREE.TextureLoader();
export async function islaTexture(file: string, repeat = true, color = true): Promise<THREE.Texture> {
  const t = await textures.loadAsync(`${import.meta.env.BASE_URL}models/isla/${file}`);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  else t.flipY = false; // mapas de datos: la fila 0 es z mínima
  t.anisotropy = 8;
  return t;
}
