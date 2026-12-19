import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Carga de los .glb de public/models (A-04). Sculta exporta Y-up, 1 u = 1 m, frente en -Z.
const loader = new GLTFLoader();

export function loadModel(file: string): Promise<THREE.Group> {
  return loader.loadAsync(`${import.meta.env.BASE_URL}models/${file}`).then((g) => g.scene);
}
