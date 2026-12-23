import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadModel } from './models';
import { paintGeometry } from './baked-model';

// Piezas de Sculta del escenario vivo (B-04): cada una es una sola geometría y un solo material toon, con todo lo demás
// por vértice. El atributo `live` sale del nombre de cada material:
//   x: brilla ("glow*": brasas, letras del cartel) · y: se mueve ("cloth*", "wing*", "spin*") · z: lleva sillares ("stone*").
// El movimiento se hace en el shader con un reloj propio, igual en el pase de color y en el de normales de la tinta.
export type LiveKind = 'still' | 'banner' | 'censer' | 'gear' | 'crow' | 'palm' | 'sail' | 'float' | 'gull' | 'crab' | 'crag';

// Cuervo: `position` pasa a tener las alas plegadas sobre el lomo (así se posa, y así lo mide el chequeo de gálibo) y
// `aOpen` guarda las abiertas del modelo.
function foldWings(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const live = geo.attributes.live;
  geo.setAttribute('aOpen', pos.clone());
  for (let i = 0; i < pos.count; i++) {
    if (live.getY(i) < 0.5) continue;
    const span = Math.max(0, Math.abs(pos.getX(i)) - 0.1);
    pos.setXYZ(i, Math.sign(pos.getX(i)) * (0.19 - span * 0.1), 0.37 - pos.getZ(i) * 0.4 - span * 0.1, pos.getZ(i) * 0.3 + span * 0.55);
  }
}

const cache = new Map<string, Promise<THREE.BufferGeometry | null>>();

// null si no cargó (con el error en consola): la Pista sigue sin esa pieza.
export function loadLive(name: string): Promise<THREE.BufferGeometry | null> {
  let p = cache.get(name);
  if (!p) {
    const file = name.includes('/') ? name : `nave/${name}`; // con carpeta: pieza de otro Mundo
    p = loadModel(`${file}.glb`)
      .then((root) => {
        root.updateMatrixWorld(true);
        const parts: THREE.BufferGeometry[] = [];
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const mat = m.material as THREE.MeshStandardMaterial;
          const g = paintGeometry(m.geometry, mat.color).applyMatrix4(m.matrixWorld);
          const is = (re: RegExp): number => (re.test(mat.name) ? 1 : 0);
          const kind = [is(/^glow/), is(/^(cloth|wing|spin)/), is(/^stone/)];
          const live = new Float32Array(g.attributes.position.count * 3);
          for (let i = 0; i < live.length; i += 3) live.set(kind, i);
          g.setAttribute('live', new THREE.BufferAttribute(live, 3));
          parts.push(g);
        });
        if (!parts.length) throw new Error(`${file}.glb sin malla`);
        const geo = mergeGeometries(parts);
        if (name === 'crow') foldWings(geo);
        return geo;
      })
      .catch((e) => {
        console.error(`No cargó ${file}.glb: la Pista sigue sin esa pieza`, e);
        cache.delete(name); // la próxima carga vuelve a intentar
        return null;
      });
    cache.set(name, p);
  }
  return p;
}

export const GEAR_AXLE = 5.2; // m del suelo al eje del engranaje (forge_gear.sculta)
export const CENSER_SWING = 0.34; // rad que se hamaca un incensario
const CLOTH_TOP = 6.8; // m: borde de arriba del paño (banner.sculta)

const HEAD = /* glsl */ `
attribute vec3 live;
uniform float uTime;
#ifdef USE_INSTANCING
#define LIVE_PHASE (instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.53)
#else
#define LIVE_PHASE 0.0
#endif
`;

// Por tipo: `normal` corre con objectNormal y `pos`, con transformed.
const MOTION: Record<LiveKind, { head: string; normal: string; pos: string }> = {
  still: { head: '', normal: '', pos: '' },
  banner: {
    // Onda que baja por el paño, con ráfagas; el borde de arriba queda quieto.
    head: `
float clothZ(vec2 p) {
  float d = max(0.0, (${CLOTH_TOP.toFixed(1)} - p.y) / 4.75);
  float t = uTime * 2.7 + LIVE_PHASE;
  float gust = 0.65 + 0.35 * sin(uTime * 0.6 + LIVE_PHASE * 0.7);
  return d * gust * (0.34 * sin(t - d * 4.6 + p.x * 1.1) + 0.12 * sin(t * 1.9 - d * 8.0 - p.x * 1.7) + 0.22);
}
`,
    normal: `
if (live.y > 0.5) {
  float z0 = clothZ(position.xy);
  objectNormal.xy -= vec2(clothZ(position.xy + vec2(0.05, 0.0)) - z0, clothZ(position.xy + vec2(0.0, 0.05)) - z0) / 0.05 * objectNormal.z;
  objectNormal = normalize(objectNormal);
}`,
    pos: 'if (live.y > 0.5) transformed.z += clothZ(position.xy);',
  },
  censer: {
    // Péndulo desde el punto de colgado (el origen).
    head: `
mat3 swing() {
  float a = ${CENSER_SWING.toFixed(2)} * sin(uTime * 1.45 + LIVE_PHASE);
  float b = 0.09 * sin(uTime * 1.13 + LIVE_PHASE * 1.7);
  float ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
  return mat3(cb, sb, 0.0, -sb, cb, 0.0, 0.0, 0.0, 1.0) * mat3(1.0, 0.0, 0.0, 0.0, ca, sa, 0.0, -sa, ca);
}
`,
    normal: 'objectNormal = swing() * objectNormal;',
    pos: 'transformed = swing() * transformed;',
  },
  gear: {
    // aSpin: velocidad (rad/s, con signo) y desfase de los dientes.
    head: `
attribute vec2 aSpin;
vec2 turnGear(vec2 p) {
  float a = uTime * aSpin.x + aSpin.y;
  float c = cos(a), s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}
`,
    normal: 'if (live.y > 0.5) objectNormal.xy = turnGear(objectNormal.xy);',
    pos: `if (live.y > 0.5) transformed.xy = turnGear(transformed.xy - vec2(0.0, ${GEAR_AXLE.toFixed(1)})) + vec2(0.0, ${GEAR_AXLE.toFixed(1)});`,
  },
  crow: {
    // aFly: 0 posado (alas plegadas sobre el lomo), 1 volando (aletea).
    head: 'attribute float aFly;\nattribute vec3 aOpen;\n',
    normal: '',
    pos: `
if (live.y > 0.5) {
  float span = max(0.0, abs(aOpen.x) - 0.1);
  float beat = sin(uTime * 15.0 + LIVE_PHASE * 5.0);
  vec3 open = vec3(aOpen.x * (1.0 - 0.12 * abs(beat)), aOpen.y + span * (0.12 + 0.62 * beat), aOpen.z);
  transformed = mix(position, open, aFly);
}`,
  },
  // Bahía Coral (M-00).
  palm: {
    // Brisa: la planta se inclina con la altura y las hojas suben y bajan, más en la punta.
    head: '',
    normal: '',
    pos: `
{
  float g = 0.6 + 0.4 * sin(uTime * 0.5 + LIVE_PHASE * 0.3);
  transformed.xz += vec2(0.0035, 0.002) * position.y * position.y * sin(uTime * 1.1 + LIVE_PHASE) * g;
  if (live.y > 0.5) transformed.y += 0.035 * dot(position.xz, position.xz) / (1.0 + 0.12 * dot(position.xz, position.xz)) * sin(uTime * 2.1 + LIVE_PHASE + atan(position.z, position.x) * 2.0) * g;
}`,
  },
  sail: {
    head: '',
    normal: '',
    pos: 'if (live.y > 0.5) transformed.z += 0.28 * sin(uTime * 1.5 + position.y * 0.55 + position.x * 0.4 + LIVE_PHASE) * step(0.0, 30.0 - position.y);',
  },
  float: {
    // Flota en el origen: sube, baja y cabecea.
    head: `
mat3 bob() {
  float a = 0.07 * sin(uTime * 0.9 + LIVE_PHASE), b = 0.05 * sin(uTime * 0.7 + LIVE_PHASE * 1.3);
  return mat3(cos(a), sin(a), 0.0, -sin(a), cos(a), 0.0, 0.0, 0.0, 1.0) * mat3(1.0, 0.0, 0.0, 0.0, cos(b), sin(b), 0.0, -sin(b), cos(b));
}
`,
    normal: 'objectNormal = bob() * objectNormal;',
    pos: 'transformed = bob() * transformed;\ntransformed.y += 0.16 * sin(uTime * 1.1 + LIVE_PHASE * 0.8);',
  },
  gull: {
    head: '',
    normal: '',
    pos: 'if (live.y > 0.5) transformed.y += abs(position.x) * 0.42 * sin(uTime * 5.0 + LIVE_PHASE * 0.0) * smoothstep(-0.3, 0.6, sin(uTime * 0.7));',
  },
  // Peñón que se escala mucho al ponerlo: las manchas van en metros, no en unidades del modelo.
  crag: {
    head: '',
    normal: '',
    pos: '#if defined(TOON) && defined(USE_INSTANCING)\nvPart = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)) * 0.45;\n#endif',
  },
  crab: {
    // Patas que caminan: se levantan de a tres, alternadas.
    head: '',
    normal: '',
    pos: `
if (live.y > 0.5) {
  float k = smoothstep(1.3, 2.4, abs(position.x));
  float w = uTime * 17.0 + floor(position.z * 1.7 + 0.5) * 2.1 + sign(position.x) * 1.6;
  transformed.y += max(0.0, sin(w)) * 0.45 * k;
  transformed.x += cos(w) * 0.22 * k;
}`,
  },
};

const FRAG_HEAD = /* glsl */ `
uniform float uTime;
varying vec3 vLive;
varying vec3 vPart;
varying vec3 vPartN;
float liveHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float liveNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(liveHash(i), liveHash(i + vec2(1.0, 0.0)), f.x), mix(liveHash(i + vec2(0.0, 1.0)), liveHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;
// Zonas de color de cómic: sillares con junta en la piedra, manchas y chorreaduras de borde duro en el resto.
const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
{
  vec3 an = abs(vPartN);
  vec2 q = an.y > 0.75 ? vPart.xz : (an.x > an.z ? vPart.zy : vPart.xy);
  float px = max(fwidth(q.x), fwidth(q.y));
  float near = 1.0 - smoothstep(0.1, 0.35, px);
  float n = 0.65 * liveNoise(q * 0.55) + 0.35 * liveNoise(q * vec2(2.4, 0.7) + 7.0);
  float aa = fwidth(n) + 0.01;
  float stain = smoothstep(0.42 - aa, 0.42 + aa, n);
  float pale = smoothstep(0.66 - aa, 0.66 + aa, n);
  float tone = mix(0.78, 1.0, stain) + 0.13 * pale;
  if (vLive.z > 0.5) {
    vec2 size = vec2(1.5, 0.8);
    vec2 b = q / size;
    float row = floor(b.y);
    b.x += 0.5 * mod(row, 2.0);
    vec2 e = fract(b);
    e = min(e, 1.0 - e) * size;
    float joint = clamp((0.035 - min(e.x, e.y)) / max(px, 1e-4) + 0.5, 0.0, 1.0) * near;
    tone *= 1.0 + (floor(liveHash(vec2(floor(b.x), row)) * 3.0) - 1.0) * 0.09 * near;
    tone *= 1.0 - 0.45 * joint;
  }
  float moving = 1.0 - 0.55 * vLive.y;
  diffuseColor.rgb *= mix(1.0, tone, (1.0 - vLive.x) * moving);
}
`;
const FRAG_GLOW = /* glsl */ `
{
  float ember = step(diffuseColor.b, 0.2); // las brasas titilan; las letras y los vidrios, no
  float flick = 1.0 - ember * 0.14 * (0.5 + 0.5 * sin(uTime * 6.3 + vPart.x * 3.1 + vPart.y * 2.3) * sin(uTime * 3.7 + vPart.z));
  outgoingLight = mix(outgoingLight, diffuseColor.rgb * flick, vLive.x);
}
#include <opaque_fragment>
`;

let ramp: THREE.DataTexture | null = null;
const toonRamp = (): THREE.DataTexture => {
  if (!ramp) {
    ramp = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat);
    ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
    ramp.needsUpdate = true;
  }
  return ramp;
};

// Material toon de un tipo de pieza. Lleva en `userData.inkNormal` su material de normales, con el mismo movimiento.
export function liveMaterial(kind: LiveKind, clock: { value: number }): THREE.MeshToonMaterial {
  const motion = MOTION[kind];
  const patchVertex = (shader: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }, extraHead: string, extraPos: string): void => {
    shader.uniforms.uTime = clock;
    shader.vertexShader = HEAD + motion.head + extraHead + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${extraPos}${motion.normal}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${motion.pos}`);
  };
  const mat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp() });
  mat.onBeforeCompile = (shader) => {
    patchVertex(shader, 'varying vec3 vLive;\nvarying vec3 vPart;\nvarying vec3 vPartN;\n', 'vLive = live;\nvPart = position;\nvPartN = normal;\n');
    shader.fragmentShader = FRAG_HEAD + shader.fragmentShader.replace('#include <color_fragment>', FRAG_COLOR).replace('#include <opaque_fragment>', FRAG_GLOW);
  };
  mat.customProgramCacheKey = () => `live-${kind}`;
  const ink = new THREE.MeshNormalMaterial();
  ink.onBeforeCompile = (shader) => patchVertex(shader, '', '');
  ink.customProgramCacheKey = () => `live-normal-${kind}`;
  mat.userData.inkNormal = ink;
  mat.addEventListener('dispose', () => ink.dispose());
  return mat;
}
