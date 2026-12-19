import * as THREE from 'three';
import type { Track } from '../sim/track';
import { createTrackMesh } from './track';
import { createKartModel, setKartPose } from './kart-model';
import { createChaseCamera } from './camera';

export interface KartFrame {
  x: number;
  z: number;
  heading: number;
  steer: number; // -1..1, + = izquierda
  wheelSpin: number; // rad acumulados
  speedRatio: number; // 0..1 respecto de maxSpeed
}

export interface RenderScene {
  render(frame: KartFrame, dtSeconds: number): void;
}

const KART_Y = 0.06; // tope del asfalto de la Pista de Sculta

export function createScene(parent: HTMLElement, _track: Track): RenderScene {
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
  const chase = createChaseCamera(camera);

  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(5, 10, 7);
  scene.add(sun);

  void createTrackMesh().then((mesh) => scene.add(mesh));
  let kartModel: THREE.Group | null = null;
  void createKartModel().then((k) => {
    kartModel = k;
    scene.add(k);
  });

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  return {
    render(f: KartFrame, dtSeconds: number): void {
      if (kartModel) {
        kartModel.position.set(f.x, KART_Y, f.z);
        kartModel.rotation.y = f.heading + Math.PI; // el modelo mira a -Z
        setKartPose(kartModel, { steer: -f.steer, wheelSpin: f.wheelSpin });
      }
      chase.update(f.x, f.z, f.heading, f.speedRatio, dtSeconds);
      renderer.render(scene, camera);
    },
  };
}
