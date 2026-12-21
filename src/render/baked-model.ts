import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadModel } from './models';

// Piezas modeladas con Sculta (B-03b): materiales de color liso. Se unen en a lo sumo dos geometrías con color por vértice:
// `solid` (piedra y metal, para un material toon) y `glow` (el material llamado "glow": llamas y brasa, sin sombreado).
export interface BakedModel {
  solid: THREE.BufferGeometry;
  glow: THREE.BufferGeometry | null;
}

export function paintGeometry(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

const cache = new Map<string, Promise<BakedModel | null>>();

// null si no cargó (con el error en consola): quien la usa sigue con su versión procedural.
export function loadBaked(file: string): Promise<BakedModel | null> {
  let p = cache.get(file);
  if (!p) {
    p = loadModel(file)
      .then((root) => {
        root.updateMatrixWorld(true);
        const solid: THREE.BufferGeometry[] = [];
        const glow: THREE.BufferGeometry[] = [];
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const mat = m.material as THREE.MeshStandardMaterial;
          const g = paintGeometry(m.geometry, mat.color).applyMatrix4(m.matrixWorld);
          (mat.name.startsWith('glow') ? glow : solid).push(g);
        });
        if (!solid.length) throw new Error(`${file} sin malla`);
        return { solid: mergeGeometries(solid), glow: glow.length ? mergeGeometries(glow) : null };
      })
      .catch((e) => {
        console.error(`No cargó ${file}: queda la versión procedural`, e);
        cache.delete(file); // la próxima carga vuelve a intentar
        return null;
      });
    cache.set(file, p);
  }
  return p;
}
