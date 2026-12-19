import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Looks del kart (A-05): A = toon con contorno, B = PBR estilizado.
// Los materiales exportados por Sculta se reemplazan por nombre (steel, graphite, accent, light, rubber).
export type KartLook = 'toon' | 'pbr';

const OUTLINE_PUSH = 0.02; // m
const PBR_PARAMS: Record<string, { metalness: number; roughness: number }> = {
  steel: { metalness: 0.9, roughness: 0.3 },
  graphite: { metalness: 0.05, roughness: 0.6 },
  accent: { metalness: 0.05, roughness: 0.55 },
  light: { metalness: 0.05, roughness: 0.5 },
  rubber: { metalness: 0, roughness: 0.95 },
};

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
function lookMaterial(look: KartLook, name: string, color: THREE.Color): THREE.Material {
  const key = `${look}:${name}:${color.getHex()}`;
  let m = cache.get(key);
  if (!m) {
    if (look === 'toon') {
      m = new THREE.MeshToonMaterial({ color, gradientMap: gradientMap() });
    } else {
      const p = PBR_PARAMS[name] ?? { metalness: 0, roughness: 0.7 };
      m = new THREE.MeshStandardMaterial({ color, ...p });
    }
    m.name = name;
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
        '#include <begin_vertex>',
        `#include <begin_vertex>\ntransformed += normalize(normal) * ${OUTLINE_PUSH.toFixed(3)};`,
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
  const hull = new THREE.Mesh(welded, outlineMaterial());
  hull.name = 'outline';
  hull.userData.isOutline = true;
  mesh.add(hull);
}

export function applyKartLook(kart: THREE.Object3D, look: KartLook): void {
  const outlineWanted = look === 'toon';
  const meshes: THREE.Mesh[] = [];
  kart.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !mesh.userData.isOutline) meshes.push(mesh);
  });
  for (const mesh of meshes) {
    const base = (mesh.userData.baseMaterial ??= mesh.material) as THREE.MeshStandardMaterial;
    mesh.material = lookMaterial(look, base.name, base.color);
    mesh.castShadow = true;
    let hull = mesh.children.find((c) => c.userData.isOutline);
    if (outlineWanted && !hull) {
      addOutline(mesh);
      hull = mesh.children.find((c) => c.userData.isOutline);
    }
    if (hull) hull.visible = outlineWanted;
  }
}
