import * as THREE from 'three';
import { loadModel } from './models';
import { createRoadMesh } from './track-mesh';
import { getNaveTerrain } from './terrain';
import type { Track } from '../sim/track';

// Malla visual de la Pista (A-04): public/models/test-loop.glb, generado por
// art/models/build-track.mjs desde src/tracks/test-loop.json (mismas muestras que la simulación).
// Las Pistas 3D (formato 2, `track.branches` con altura) se arman en código desde las muestras de la sim.
export async function createTrackMesh(id: string, track: Track): Promise<THREE.Group> {
  if (id !== 'test-loop') return createRoadMesh(track, id === 'nave-quemada' ? getNaveTerrain(track) : undefined);
  const group = await loadModel('test-loop.glb');
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat.name === 'grass') {
      // Empuja el pasto hacia atrás en profundidad: refuerzo contra el parpadeo de lejos.
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = 4;
      mat.polygonOffsetUnits = 4;
    }
  });
  return group;
}
