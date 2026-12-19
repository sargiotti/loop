import * as THREE from 'three';
import type { Track } from '../sim/track';
import { createTrackMesh } from './track';

export interface RenderScene {
  render(): void;
}

// Cámara fija, alta, mirando la Pista entera (temporal hasta H1-02).
function frameTrack(camera: THREE.PerspectiveCamera, track: Track): void {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const sm of track.samples) {
    minX = Math.min(minX, sm.x);
    maxX = Math.max(maxX, sm.x);
    minZ = Math.min(minZ, sm.z);
    maxZ = Math.max(maxZ, sm.z);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const radius = Math.max(maxX - minX, maxZ - minZ) / 2 + track.width;

  const fovRad = THREE.MathUtils.degToRad(camera.fov / 2);
  const fitAspect = Math.min(1, camera.aspect);
  const dist = (radius / (Math.tan(fovRad) * fitAspect)) * 1.1;

  camera.position.set(cx, dist, cz + dist * 0.3);
  camera.lookAt(cx, 0, cz);
}

export function createScene(parent: HTMLElement, track: Track): RenderScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  parent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87ceeb);

  const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    1, // near alto: con 0.1 la profundidad no alcanza a 400 m y el asfalto parpadea
    5000,
  );
  frameTrack(camera, track);

  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(5, 10, 7);
  scene.add(sun);

  void createTrackMesh().then((mesh) => scene.add(mesh));

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    frameTrack(camera, track);
    camera.updateProjectionMatrix();
  });

  return {
    render(): void {
      renderer.render(scene, camera);
    },
  };
}
