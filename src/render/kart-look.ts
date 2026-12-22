import * as THREE from 'three';
import { addKartLight } from './toon-light';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Look toon del kart (A-06): materiales toon + contorno fino de casco invertido.
// Los materiales exportados se reemplazan por toon, conservando color y textura.
// El contorno crece proporcional a la distancia a la cámara: ~0,6 cm a 5 m.
const OUTLINE_PER_METER = 0.0012;

let gradient: THREE.DataTexture | undefined;
function gradientMap(): THREE.DataTexture {
  if (!gradient) {
    gradient = new THREE.DataTexture(new Uint8Array([70, 160, 255]), 3, 1, THREE.RedFormat);
    gradient.minFilter = THREE.NearestFilter;
    gradient.magFilter = THREE.NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

const cache = new Map<string, THREE.Material>();
// Color por Jugador en mallas texturizadas: los píxeles naranjas de la textura (acento de los
// assets de 3DAIStudio) toman el color de acento, conservando la luminancia (las sombras de la
// textura siguen ahí). Grises, negros y metales no cambian.
function addAccentSwap(m: THREE.MeshToonMaterial, accent: THREE.Color): void {
  m.onBeforeCompile = (shader) => {
    addKartLight(shader);
    shader.uniforms.uAccent = { value: accent };
    shader.fragmentShader = 'uniform vec3 uAccent;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
{
  vec3 c = diffuseColor.rgb;
  float orange = smoothstep(0.12, 0.3, c.r - c.b) * smoothstep(0.04, 0.14, c.r - c.g)
    * step(c.b, c.g);
  vec3 w = vec3(0.299, 0.587, 0.114);
  vec3 tinted = uAccent * (dot(c, w) / max(dot(uAccent, w), 0.02));
  diffuseColor.rgb = mix(c, clamp(tinted, 0.0, 1.0), orange);
}`,
    );
  };
  m.customProgramCacheKey = () => 'accent-swap';
}

function toonMaterial(name: string, color: THREE.Color, map: THREE.Texture | null,
  accent?: THREE.Color): THREE.Material {
  const swap = map && accent ? accent.getHex() : -1;
  const key = `${name}:${color.getHex()}:${map?.uuid ?? ''}:${swap}`;
  let m = cache.get(key);
  if (!m) {
    const toon = new THREE.MeshToonMaterial({ color, map, gradientMap: gradientMap() });
    toon.onBeforeCompile = addKartLight;
    toon.customProgramCacheKey = () => 'kart-light';
    if (map && accent) addAccentSwap(toon, accent.clone());
    toon.name = name;
    m = toon;
    cache.set(key, m);
  }
  return m;
}

let outlineMat: THREE.MeshBasicMaterial | undefined;
function outlineMaterial(): THREE.MeshBasicMaterial {
  if (!outlineMat) {
    outlineMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide });
    outlineMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
float outlineDist = length( mvPosition.xyz );
#ifdef USE_SKINNING
vec3 hullNormal = objectNormal;
#else
vec3 hullNormal = normal;
#endif
mvPosition.xyz += normalize( normalMatrix * hullNormal ) * ${OUTLINE_PER_METER.toFixed(4)} * outlineDist;
gl_Position = projectionMatrix * mvPosition;`,
      );
    };
  }
  return outlineMat;
}

// Casco invertido: malla clonada con normales suavizadas (vértices soldados), cara trasera.
function addOutline(mesh: THREE.Mesh): void {
  const g = mesh.geometry.clone();
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g.deleteAttribute('color');
  const welded = mergeVertices(g, 1e-4);
  welded.computeVertexNormals();
  const skinned = mesh as THREE.SkinnedMesh;
  let hull: THREE.Mesh;
  if (skinned.isSkinnedMesh) {
    const s = new THREE.SkinnedMesh(welded, outlineMaterial());
    s.bind(skinned.skeleton, skinned.bindMatrix);
    hull = s;
  } else hull = new THREE.Mesh(welded, outlineMaterial());
  hull.name = 'outline';
  hull.userData.isOutline = true;
  mesh.add(hull);
}

export function applyKartLook(kart: THREE.Object3D, accent?: number): void {
  const accentColor = accent === undefined ? undefined : new THREE.Color(accent);
  const meshes: THREE.Mesh[] = [];
  const rider = new Set<THREE.Object3D>(); // el Personaje conserva sus colores: el acento es solo del kart
  kart.getObjectByName('rider')?.traverse((o) => rider.add(o));
  kart.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !mesh.userData.isOutline && !mesh.userData.ownLook) meshes.push(mesh);
  });
  for (const mesh of meshes) {
    const base = (mesh.userData.baseMaterial ??= mesh.material) as THREE.MeshStandardMaterial;
    mesh.material = toonMaterial(base.name, base.color, base.map, rider.has(mesh) ? undefined : accentColor);
    mesh.castShadow = true;
    if (!mesh.children.some((c) => c.userData.isOutline)) addOutline(mesh);
  }
}
