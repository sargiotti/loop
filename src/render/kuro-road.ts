import * as THREE from 'three';
import { createRoadMesh } from './track-mesh';
import type { RoadPalette } from './track-mesh';
import { createTerrain, terrainCell } from './terrain';
import type { Terrain } from './terrain';
import { quality } from './quality';
import type { Track } from '../sim/track';

// Carretera y suelo de Kuro City (K-03): asfalto seco con líneas pintadas, muros de hormigón violeta con un tubo de neón
// corrido y veredas de baldosas. La malla es la de siempre (track-mesh); acá van los colores y el dibujo.

const PALETTE: RoadPalette = {
  asphalt: 0x2a2838, asphaltAlt: 0x2d2b3c, shoulder: 0x4a4266, skirt: 0x3a3454, wall: 0x6f669a, wallTop: 0x978dc4,
  red: 0xff2f8e, bone: 0xf3ecdf, yellow: 0xf4ea2a, black: 0x14121d, land: 0x1fa79c, landAlt: 0xe4f6f2,
  pillar: 0x5d5482, floor: 0x0d0a18, iron: 0x2b2742, gore: 0xff2f8e, edgeB: 0x1fdfe6,
};

const terrains = new WeakMap<Track, Terrain>();
export function getKuroTerrain(track: Track): Terrain {
  let t = terrains.get(track);
  if (!t) terrains.set(track, (t = createTerrain(track)));
  return t;
}

const PARS = /* glsl */ `
varying vec3 vWPos;
varying vec4 vRoad; // s, lateral, clase, posición de borde a borde (-1..1)
vec3 roadGlow = vec3(0.0);
float kHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float kNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kHash(i), kHash(i + vec2(1.0, 0.0)), f.x), mix(kHash(i + vec2(0.0, 1.0)), kHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Línea de semiancho w a la distancia d; cuando mide menos que un píxel baja su intensidad en vez de titilar.
float kLine(float d, float w, float f) { return clamp((w - d) / f + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / f); }
`;

const BODY = /* glsl */ `
if (vRoad.z > 4.5) {
  // Cara interior del muro: tubo de neón corrido, celeste en las rectas, rosa en las curvas y verde en el canal.
  vec2 p = vRoad.xy;
  vec2 f = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), 1e-4);
  vec3 neon = p.x > 1640.0 && p.x < 1832.0 ? vec3(0.08, 0.9, 0.38) : (vRoad.w > 0.5 ? vec3(1.0, 0.06, 0.38) : vec3(0.03, 0.75, 0.85));
  float gap = 1.0 - kLine(abs(fract(p.x / 6.0) - 0.5) * 6.0, 0.12, f.x);
  float tube = kLine(abs(p.y - 0.26), 0.055, f.y) * gap;
  diffuseColor.rgb *= 0.9 - 0.4 * (1.0 - gap);
  roadGlow = neon * (tube * 2.6 + 0.3 * exp(-abs(p.y - 0.26) * 5.0));
} else if (vRoad.z > 3.5) {
  // Muro de contención: paños de hormigón, manchas y un tubo de neón bajo la cornisa. x = s, y = m bajo el borde.
  vec2 p = vRoad.xy;
  vec2 f = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), 1e-4);
  float jx = abs(fract(p.x / 6.0) - 0.5) * 6.0;
  float jy = abs(fract(p.y / 3.0 + 0.5) - 0.5) * 3.0;
  float stain = smoothstep(0.5, 0.62, kNoise(vec2(p.x * 0.5, p.y * 0.16)));
  vec3 col = vec3(0.115, 0.095, 0.2) * (0.86 + 0.28 * kHash(floor(vec2(p.x / 6.0 + 0.5, p.y / 3.0 + 0.5)))) * (1.0 - 0.28 * stain);
  col *= 1.0 - 0.6 * max(kLine(jx, 0.06, f.x), kLine(jy, 0.05, f.y));
  float tube = kLine(abs(p.y - 0.75), 0.09, f.y);
  float halo = exp(-abs(p.y - 0.75) * 2.2);
  vec3 neon = mod(floor(p.x / 48.0), 2.0) < 0.5 ? vec3(1.0, 0.06, 0.38) : vec3(0.03, 0.75, 0.85);
  diffuseColor.rgb = col;
  roadGlow = col * 0.3 + neon * (tube * 2.6 + halo * 0.25);
} else if (vRoad.z < 0.5) {
  // Muros bajos, islas y pilares: junta cada 3 m en lo vertical, lisos arriba.
  float up = step(0.6, abs(normalize(cross(dFdx(vWPos), dFdy(vWPos))).y));
  diffuseColor.rgb *= mix(0.86 + 0.2 * kNoise(vWPos.xz * 0.7 + vWPos.y), 1.0, up);
} else if (vRoad.z < 1.5) {
  // Asfalto seco: parches de reparación, línea central cortada y líneas finas junto al borde.
  vec2 p = vRoad.xy;
  vec2 f = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), 1e-4);
  vec2 g = vWPos.xz;
  float patchy = smoothstep(0.56, 0.6, kNoise(g * 0.16)) * 0.16 - smoothstep(0.6, 0.64, kNoise(g * 0.31 + 9.0)) * 0.12;
  float far = 1.0 - smoothstep(0.05, 0.25, max(f.x, f.y));
  float grain = (kHash(floor(g * 9.0)) - 0.5) * 0.14 * far;
  diffuseColor.rgb *= 1.0 + patchy + grain;
  float dash = kLine(abs(p.y), 0.13, f.y) * step(fract(p.x / 8.0), 0.45);
  float side = kLine(abs(abs(vRoad.w) - 0.88), 0.012, max(fwidth(vRoad.w), 1e-4));
  float worn = 0.55 + 0.45 * smoothstep(0.35, 0.6, kNoise(g * 1.6));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.58, 0.66), max(dash, side) * 0.7 * worn);
  // Luz de los faroles (cada 24 m, alternando lado: kuro-scenery) y de las guirnaldas del mercado, pintada en el piso.
  float mk = smoothstep(226.0, 246.0, p.x) * (1.0 - smoothstep(438.0, 462.0, p.x)) * step(vWPos.y, 6.0);
  float k = floor((p.x - 2.0) / 24.0);
  float along = p.x - 14.0 - 24.0 * k;
  float across = p.y - (mod(k, 2.0) < 0.5 ? -1.0 : 1.0) * 6.5;
  float gAlong = (fract((p.x - 250.5) / 19.0) - 0.5) * 19.0;
  vec3 lamp = (vWPos.y > 10.0 ? vec3(1.0, 0.2, 0.55) : (mod(k, 4.0) < 1.5 ? vec3(0.12, 0.75, 0.9) : vec3(1.0, 0.62, 0.3)));
  if (p.x > 1640.0 && p.x < 1832.0) lamp = vec3(0.2, 0.95, 0.5); // canal
  roadGlow = lamp * (1.0 - mk) * (0.2 * exp(-(along * along + across * across) / 9.0) + 0.13 * exp(-(along * along + across * across) / 42.0));
  roadGlow += vec3(1.0, 0.5, 0.25) * 0.12 * mk * exp(-(gAlong * gAlong + p.y * p.y * 0.3) / 34.0);
  roadGlow *= 1.0 + patchy;
} else {
  roadGlow = diffuseColor.rgb * 0.08; // pianos, pads y rayas: pintura que se lee de noche
}
`;

// Normales continuas en la calzada: con caras planas, los peraltes torcidos vistos al ras se llenaban de tinta falsa.
export function smoothFloor(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const road = g.getAttribute('road');
  if (!road) return;
  const sums = new Map<string, THREE.Vector3>();
  const n = new THREE.Vector3();
  const floor = (i: number): boolean => road.getZ(i) > 0.5 && road.getZ(i) < 3.5 && nor.getY(i) > 0.6;
  const key = (i: number): string => `${Math.round(pos.getX(i) * 20)},${Math.round(pos.getY(i) * 4)},${Math.round(pos.getZ(i) * 20)}`;
  for (let i = 0; i < pos.count; i++) {
    if (!floor(i)) continue;
    const k = key(i);
    (sums.get(k) ?? sums.set(k, new THREE.Vector3()).get(k)!).add(n.fromBufferAttribute(nor, i));
  }
  for (let i = 0; i < pos.count; i++) {
    if (!floor(i)) continue;
    n.copy(sums.get(key(i))!).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
}

// Material de normales de la calle: marca la calzada con alfa 0, y la tinta no dibuja los quiebres entre dos puntos de calzada
// (en los peraltes vistos al ras eran una nube de puntos negros).
export function floorInk(): THREE.Material {
  const m = new THREE.MeshNormalMaterial();
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec4 road;\nvarying float vCls;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCls = road.z;');
    sh.fragmentShader = 'varying float vCls;\n' + sh.fragmentShader.replace(/}\s*$/, '  if (vCls > 0.5 && vCls < 3.5) gl_FragColor.a = 0.0;\n}');
  };
  m.customProgramCacheKey = () => 'kuro-floor-ink';
  return m;
}

function dress(road: THREE.Object3D): void {
  const done = new Set<THREE.Material>();
  road.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.receiveShadow = true;
    smoothFloor(m.geometry);
    const mat = m.material as THREE.MeshStandardMaterial;
    if (!mat.vertexColors || done.has(mat)) return;
    done.add(mat);
    mat.userData.inkNormal = floorInk();
    mat.color.setRGB(1.35, 1.3, 1.35);
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'attribute vec4 road;\nvarying vec3 vWPos;\nvarying vec4 vRoad;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRoad = road;');
      shader.fragmentShader =
        PARS +
        shader.fragmentShader
          .replace('#include <color_fragment>', `#include <color_fragment>\n${BODY}`)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += roadGlow;');
    };
    mat.customProgramCacheKey = () => 'kuro-road';
  });
}

// Baldosas de vereda, 8 m por repetición.
function pavingTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = Math.round(46 + rnd() * 14);
    g.fillStyle = `rgb(${v},${v - 6},${v + 26})`;
    g.fillRect(i * 64, j * 64, 64, 64);
  }
  g.strokeStyle = '#1b172c';
  g.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    g.beginPath();
    g.moveTo(i * 64, 0); g.lineTo(i * 64, 256); g.moveTo(0, i * 64); g.lineTo(256, i * 64);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(0.125, 0.125); // las uv del terreno están en metros
  t.anisotropy = 8;
  return t;
}

export function createKuroRoad(track: Track): THREE.Group {
  const terrain = getKuroTerrain(track);
  const group = createRoadMesh(track, terrain, PALETTE, true);
  dress(group);
  const { ground, under } = terrain.mesh(terrainCell(quality.level === 'low'), pavingTexture());
  (ground.material as THREE.MeshStandardMaterial).color.set(0xffffff);
  (under.material as THREE.MeshBasicMaterial).color.set(0x0d0a18);
  group.add(ground, under);
  return group;
}
