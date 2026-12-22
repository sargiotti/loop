import * as THREE from 'three';
import { quality } from './quality';

// Sombra del sol o la luna alrededor del kart. El foco avanza de a un texel del mapa: sin eso los bordes titilan al andar.
const HALF = 56; // m a cada lado
const FAR = 150; // m de la luz al foco
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const p = new THREE.Vector3();

export function setupSunShadow(sun: THREE.DirectionalLight, renderer: THREE.WebGLRenderer): void {
  const low = quality.level === 'low';
  const half = low ? 40 : HALF;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(low ? 1024 : 2048);
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -half;
  cam.right = cam.top = half;
  cam.near = 1;
  cam.far = FAR * 2;
  cam.updateProjectionMatrix();
  sun.shadow.bias = -0.0008;
  // ~3 texeles del mapa: con menos, las caras que no miran al sol (bajo puentes, rosetón, vigas) se rayan de acné.
  sun.shadow.normalBias = 0.25;
}

// `dir`: hacia la luz, normalizado.
export function aimSun(sun: THREE.DirectionalLight, dir: THREE.Vector3, x: number, y: number, z: number): void {
  const texel = (sun.shadow.camera.right * 2) / sun.shadow.mapSize.x;
  right.crossVectors(THREE.Object3D.DEFAULT_UP, dir).normalize();
  up.crossVectors(dir, right);
  p.set(x, y, z);
  const a = p.dot(right);
  const b = p.dot(up);
  p.addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(up, Math.round(b / texel) * texel - b);
  sun.target.position.copy(p);
  sun.position.copy(p).addScaledVector(dir, FAR);
  sun.target.updateMatrixWorld();
}
