import * as THREE from 'three';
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
function toonMaterial(name: string, color: THREE.Color, map: THREE.Texture | null): THREE.Material {
  const key = `${name}:${color.getHex()}:${map?.uuid ?? ''}`;
  let m = cache.get(key);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color, map, gradientMap: gradientMap() });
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
        '#include <project_vertex>',
        `vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
float outlineDist = length( mvPosition.xyz );
mvPosition.xyz += normalize( normalMatrix * normal ) * ${OUTLINE_PER_METER.toFixed(4)} * outlineDist;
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
  const hull = new THREE.Mesh(welded, outlineMaterial());
  hull.name = 'outline';
  hull.userData.isOutline = true;
  mesh.add(hull);
}

export function applyKartLook(kart: THREE.Object3D): void {
  const meshes: THREE.Mesh[] = [];
  kart.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !mesh.userData.isOutline) meshes.push(mesh);
  });
  for (const mesh of meshes) {
    const base = (mesh.userData.baseMaterial ??= mesh.material) as THREE.MeshStandardMaterial;
    mesh.material = toonMaterial(base.name, base.color, base.map);
    mesh.castShadow = true;
    if (!mesh.children.some((c) => c.userData.isOutline)) addOutline(mesh);
  }
}
