import * as THREE from 'three';
import type { Track } from '../sim/track';
import { getLand, LAND_NOISE, MARKS } from './bahia-land';
import { floorInk, smoothFloor } from './kuro-road';
import { createRoadMesh } from './track-mesh';
import type { RoadPalette } from './track-mesh';

// Carretera de Bahía Coral (M-00): la misma malla de siempre con un piso distinto por tramo, para que cada lugar se sienta
// otro: tablas en el pueblo, arena apisonada, puente de madera, tierra de selva, losas talladas, piedra coral y cubierta.
// Las rutas B llevan el suyo: banco de arena mojada, piedra del salto y canal de agua del Tobogán.

const PALETTE: RoadPalette = {
  asphalt: 0xffffff, asphaltAlt: 0xfafafa, shoulder: 0xd9b572, skirt: 0xffffff, wall: 0xcfae78, wallTop: 0xecd3a0,
  red: 0xff5a4a, bone: 0xfffaf0, yellow: 0xffd23e, black: 0x1c4a66, land: 0x1fb5a8, landAlt: 0xf4fff8,
  pad: 0x28d7ff, pillar: 0xd8bd8c, floor: 0x2a93a0, iron: 0x7a4a26, gore: 0xff7a3c, edgeB: 0x18b7c9,
};

const KIND = { boards: 0, sand: 1, bridge: 2, dirt: 3, tiles: 4, coral: 5, deck: 6, wet: 7, slide: 8 };
// Desde qué s de la principal va cada piso.
const ZONES: [number, number][] = [
  [0, KIND.boards], [MARKS.T1[0] - 6, KIND.sand], [MARKS.G1[0] + 4, KIND.bridge], [MARKS.G3[1] - 4, KIND.sand], [MARKS.W1[0], KIND.dirt], [MARKS.W2[0] + 34, KIND.tiles],
  [MARKS.PRE[0] + 6, KIND.coral], [MARKS.V9[1], KIND.sand], [MARKS.ATT[0] + 6, KIND.deck], [MARKS.ATT[0] + 64, KIND.sand], [MARKS.ATT[1] - 62, KIND.boards],
];

const PARS = /* glsl */ `
varying vec3 vWPos;
varying vec4 vRoad; // s, lateral, clase, posición de borde a borde (-1..1)
uniform vec2 uZones[${ZONES.length}];
uniform float uTime;
vec3 roadGlow = vec3(0.0);
${LAND_NOISE}
// Línea de semiancho w a la distancia d; cuando mide menos que un píxel baja su intensidad en vez de titilar.
float line(float d, float w, float f) { return clamp((w - d) / f + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / f); }
float rep(float x, float n) { return abs(fract(x / n + 0.5) - 0.5) * n; } // distancia al múltiplo de n más cercano
vec3 sandCol(vec2 g, float wet) {
  vec3 c = mix(vec3(0.72, 0.50, 0.27), vec3(0.82, 0.62, 0.36), smoothstep(0.4, 0.6, lNoise(g * 0.22)));
  return mix(c, vec3(0.62, 0.47, 0.29), wet);
}
// Tablas cruzadas de ancho w: tono por tabla, junta y clavos.
vec3 planks(vec2 p, vec2 f, float w, vec3 a, vec3 b, float seed) {
  float id = floor(p.x / w);
  float k = lHash(vec2(id, seed));
  vec3 c = mix(a, b, floor(k * 4.0) / 3.0);
  c *= 0.92 + 0.14 * smoothstep(0.45, 0.6, lNoise(vec2(p.x * 5.0, p.y * 0.55 + id * 3.0)));
  float gap = line(rep(p.x, w), 0.035, f.x);
  float nail = line(length(vec2(abs(fract(p.x / w) - 0.5) * w - w * 0.22, abs(abs(p.y) - 5.2))), 0.05, max(f.x, f.y));
  return c * (1.0 - 0.62 * gap) * (1.0 - 0.5 * nail);
}
vec3 floorOf(float kind, vec2 p, vec2 f, vec2 g) {
  float near = 1.0 - smoothstep(0.05, 0.3, max(f.x, f.y));
  float big = lNoise(g * 0.16);
  if (kind < 0.5) return planks(p, f, 0.62, vec3(0.55, 0.34, 0.19), vec3(0.70, 0.47, 0.28), 1.0);
  if (kind < 1.5) {
    // Arena apisonada: dos huellas oscuras y surcos finos.
    vec3 c = sandCol(g, 0.0);
    float rut = smoothstep(1.5, 0.4, abs(abs(p.y) - 2.6 - 0.5 * sin(p.x * 0.05)));
    c *= 1.0 - rut * (0.2 + 0.1 * step(0.5, fract(p.x * 1.6 + abs(p.y) * 0.8)) * near);
    return c * (1.0 - 0.14 * step(0.982, lHash(floor(g * 3.3))) * near);
  }
  if (kind < 2.5) return planks(p, f, 0.78, vec3(0.5, 0.31, 0.18), vec3(0.68, 0.45, 0.27), 5.0) * (1.0 - 0.25 * line(abs(abs(p.y) - 3.6), 0.14, f.y));
  if (kind < 3.5) {
    // Tierra de selva: rojiza, con piedras y pasto que se mete por los bordes.
    vec3 c = mix(vec3(0.46, 0.27, 0.15), vec3(0.6, 0.38, 0.21), smoothstep(0.4, 0.58, lNoise(g * 0.3)));
    vec2 q = g * 0.8, i = floor(q), e = fract(q) - 0.5;
    float r = 0.16 + 0.16 * lHash(i + 7.0);
    float st = step(0.62, lHash(i)) * line(length(e - 0.3 * (vec2(lHash(i + 1.0), lHash(i + 2.0)) - 0.5)), r, max(f.x, f.y));
    c = mix(c, vec3(0.66, 0.55, 0.42), st * near);
    float gr = smoothstep(0.1, 0.16, abs(vRoad.w) - 0.88 + 0.22 * (lNoise(g * 0.9) - 0.3));
    return mix(c, vec3(0.22, 0.47, 0.13), gr);
  }
  if (kind < 4.5) {
    // Losas del templo con un círculo tallado cada 16 m.
    vec2 b = vec2(p.x / 2.6, p.y / 2.6 + 0.5 * mod(floor(p.x / 2.6), 2.0));
    float k = lHash(floor(b));
    vec3 c = mix(vec3(0.47, 0.46, 0.36), vec3(0.62, 0.6, 0.48), floor(k * 3.0) / 2.0);
    vec2 e = (0.5 - abs(fract(b) - 0.5)) * 2.6;
    c *= 1.0 - 0.45 * max(line(e.x, 0.05, f.x), line(e.y, 0.05, f.y));
    float ring = length(vec2(rep(p.x, 16.0), p.y));
    float px = max(f.x, f.y);
    float glyph = max(max(line(abs(ring - 3.3), 0.16, px), line(abs(ring - 2.3), 0.08, px)), line(abs(ring - 1.0), 0.14, px) );
    c = mix(c, vec3(0.13, 0.5, 0.52), glyph * 0.75);
    float moss = smoothstep(0.62, 0.68, lNoise(g * 0.35));
    return mix(c, vec3(0.35, 0.52, 0.22), moss * 0.55);
  }
  if (kind < 5.5) {
    // Piedra coral: bloques grandes, casi blancos.
    vec2 b = vec2(p.x / 4.2, p.y / 2.8 + 0.5 * mod(floor(p.x / 4.2), 2.0));
    vec2 e = (0.5 - abs(fract(b) - 0.5)) * vec2(4.2, 2.8);
    vec3 c = mix(vec3(0.66, 0.53, 0.38), vec3(0.80, 0.68, 0.50), floor(lHash(floor(b)) * 3.0) / 2.0) * (0.95 + 0.1 * step(0.5, big));
    c *= 1.0 - 0.32 * max(line(e.x, 0.05, f.x), line(e.y, 0.05, f.y));
    float dash = line(abs(p.y), 0.16, f.y) * step(fract(p.x / 8.0), 0.45);
    return mix(c, vec3(0.1, 0.62, 0.68), dash * 0.7);
  }
  if (kind < 6.5) return planks(p.yx + vec2(0.0, 0.0), f.yx, 0.9, vec3(0.42, 0.27, 0.17), vec3(0.57, 0.39, 0.25), 9.0) * (1.0 - 0.4 * line(rep(p.x, 6.0), 0.04, f.x));
  if (kind < 7.5) {
    // Arena mojada con un velo de agua que va y viene.
    float w = lNoise(g * 0.35 + vec2(0.0, uTime * 0.25));
    vec3 c = mix(sandCol(g, 0.75), vec3(0.45, 0.83, 0.78), 0.35 + 0.3 * smoothstep(0.45, 0.55, w));
    return mix(c, vec3(1.0), 0.75 * line(abs(w - 0.55), 0.018, max(fwidth(w), 1e-4)));
  }
  // Tobogán: agua que corre.
  float k = floor(p.y / 0.7);
  float run = p.x / (5.0 + 4.0 * lHash(vec2(k, 2.0))) - uTime * (2.0 + 1.6 * lHash(vec2(k, 4.0)));
  float st = step(0.45, lHash(vec2(k, floor(run)))) * step(fract(run), 0.6) * step(abs(fract(p.y / 0.7) - 0.5), 0.2);
  vec3 c = mix(vec3(0.05, 0.62, 0.8), vec3(0.2, 0.82, 0.9), step(0.5, lNoise(vec2(p.y * 0.9, p.x * 0.18 - uTime * 2.0))));
  c = mix(c, vec3(0.92, 1.0, 1.0), st * 0.85 * (1.0 - smoothstep(0.2, 0.6, f.y)));
  return mix(c, vec3(1.0), smoothstep(0.8, 0.95, abs(vRoad.w) + 0.12 * sin(p.x * 1.4 - uTime * 9.0)) * 0.8);
}
`;

const BODY = /* glsl */ `
{
  vec2 p = vRoad.xy;
  vec2 f = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), 1e-4);
  vec2 g = vWPos.xz;
  if (vRoad.z > 3.5 && vRoad.z < 4.5) {
    // Muro de contención: madera bajo el puente y la costa, bloques de coral en lo alto. x = s, y = m bajo el borde.
    vec3 c;
    if (vWPos.y < 4.5 && ROUTE != 1) {
      c = planks(p, f, 0.8, vec3(0.42, 0.27, 0.16), vec3(0.58, 0.39, 0.24), 3.0) * (1.0 - 0.45 * line(rep(p.y + 0.4, 1.6), 0.06, f.y));
    } else {
      vec2 b = vec2(p.x / 2.4 + 0.5 * mod(floor(p.y / 1.2), 2.0), p.y / 1.2);
      vec2 e = (0.5 - abs(fract(b) - 0.5)) * vec2(2.4, 1.2);
      c = mix(vec3(0.66, 0.52, 0.37), vec3(0.85, 0.7, 0.51), floor(lHash(floor(b)) * 3.0) / 2.0);
      c *= 1.0 - 0.4 * max(line(e.x, 0.05, f.x), line(e.y, 0.05, f.y));
      c = mix(c, vec3(0.3, 0.52, 0.2), smoothstep(0.6, 0.66, lNoise(vec2(p.x * 0.35, p.y * 0.2))) * 0.8);
    }
    diffuseColor.rgb = c;
  } else if (vRoad.z < 0.5) {
    float up = step(0.6, abs(normalize(cross(dFdx(vWPos), dFdy(vWPos))).y));
    diffuseColor.rgb *= mix(0.84 + 0.2 * step(0.5, lNoise(g * 0.7 + vWPos.y)), 1.0, up);
  } else if (vRoad.z < 1.5) {
    float kind = 0.0;
#if ROUTE == 0
    float edge = 1e3;
    for (int i = 0; i < ${ZONES.length}; i++) {
      float from = uZones[i].x + 2.2 * (lNoise(vec2(p.y * 0.7, float(i) * 9.0)) - 0.5) * step(0.5, float(i));
      if (p.x >= from) kind = uZones[i].y;
      if (i > 0) edge = min(edge, abs(p.x - from));
    }
    diffuseColor.rgb *= floorOf(kind, p, f, g);
    diffuseColor.rgb *= 1.0 - 0.3 * line(edge, 0.12, f.x);
#else
    diffuseColor.rgb *= floorOf(ROUTE == 1 ? 5.0 : (ROUTE == 2 ? 7.0 : 8.0), p, f, g);
#endif
  }
}
`;

const clock = { value: 0 }; // agua del Tobogán y del banco de arena
export const roadClock = clock;

export function createBahiaRoad(track: Track): THREE.Group {
  const land = getLand(track);
  const group = createRoadMesh(track, land, PALETTE, true);
  const zones = { value: ZONES.map(([s, k]) => new THREE.Vector2(s, k)) };
  const mats = new Map<string, THREE.Material>();
  const dress = (base: THREE.Material, route: number): THREE.Material => {
    const key = `${base.uuid}:${route}`;
    let mat = mats.get(key) as THREE.MeshToonMaterial | undefined;
    if (mat) return mat;
    mat = new THREE.MeshToonMaterial({ vertexColors: true, side: base.side });
    mat.polygonOffset = base.polygonOffset;
    mat.polygonOffsetFactor = base.polygonOffsetFactor;
    mat.polygonOffsetUnits = base.polygonOffsetUnits;
    mat.defines = { ...mat.defines, ROUTE: route };
    mat.userData.inkNormal = floorInk();
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uZones = zones;
      sh.uniforms.uTime = clock;
      sh.vertexShader = 'attribute vec4 road;\nvarying vec3 vWPos;\nvarying vec4 vRoad;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRoad = road;');
      sh.fragmentShader = PARS + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${BODY}`);
    };
    mat.customProgramCacheKey = () => `bahia-road-${route}`;
    mats.set(key, mat);
    return mat;
  };
  const ROUTES = ['main', 'salto', 'banco', 'tobogan'];
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.receiveShadow = true;
    if (!(m.material as THREE.MeshStandardMaterial).vertexColors || !m.geometry.getAttribute('road')) return;
    smoothFloor(m.geometry);
    m.material = dress(m.material as THREE.Material, Math.max(0, ROUTES.indexOf(m.name.replace('road:', ''))));
  });
  group.add(land.ground());
  return group;
}
