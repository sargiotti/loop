import * as THREE from 'three';
import { loadModel } from './models';

// Malla visual de la Pista (A-04): public/models/test-loop.glb, generado por
// art/models/build-track.mjs desde src/tracks/test-loop.json (mismas muestras que la simulación).
export async function createTrackMesh(): Promise<THREE.Group> {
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
