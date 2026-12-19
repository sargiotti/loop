import * as THREE from 'three';
import type { Track } from '../sim/track';
import { createTrackMesh } from './track';
import { createKartModel, setKartPose } from './kart-model';
import { createChaseCamera } from './camera';
import { createDriftFx } from './drift-fx';
import { createKartMotion } from './kart-motion';
import { createInkPass } from './ink-pass';

export interface KartFrame {
  x: number;
  z: number;
  heading: number;
  steer: number; // -1..1, + = izquierda
  wheelSpin: number; // rad acumulados
  speedRatio: number; // 0..1 respecto de maxSpeed
  drifting: boolean;
  driftLevel: number; // 0..3
  driftSlide: number; // rad, apertura visual del Derrape (+ = izquierda)
  boosting: boolean;
  vx: number; // m/s, velocidad en el mundo
  vz: number;
  speed: number; // m/s hacia adelante (con signo)
  yawRate: number; // rad/s (+ = izquierda)
  accelLong: number; // m/s²
  impact: number; // m/s, último choque (decae)
  offTrack: boolean;
}

export interface RenderScene {
  render(frame: KartFrame, dtSeconds: number): void;
}

const KART_Y = 0.06; // tope del asfalto de la Pista de Sculta
const HOP_HEIGHT = 0.25; // m, salto visual al entrar al Derrape
const HOP_TIME = 0.22; // s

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
  const ink = createInkPass(renderer, scene, camera);

  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(5, 10, 7);
  scene.add(sun);

  void createTrackMesh().then((mesh) => scene.add(mesh));
  // root: posición y rumbo; tilt: roll/pitch/rebote (peso visual); dentro va el modelo sin tocar.
  const kartRoot = new THREE.Group();
  const kartTilt = new THREE.Group();
  kartRoot.add(kartTilt);
  scene.add(kartRoot);
  const motion = createKartMotion();
  let kartModel: THREE.Group | null = null;
  let fx: ReturnType<typeof createDriftFx> | null = null;
  void createKartModel().then((k) => {
    kartModel = k;
    kartTilt.add(k);
    fx = createDriftFx(scene, k);
  });
  let wasDrifting = false;
  let hopT = HOP_TIME; // >= HOP_TIME: sin salto

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  return {
    render(f: KartFrame, dtSeconds: number): void {
      if (f.drifting && !wasDrifting) hopT = 0;
      wasDrifting = f.drifting;
      hopT += dtSeconds;
      const hop = hopT < HOP_TIME ? HOP_HEIGHT * Math.sin((Math.PI * hopT) / HOP_TIME) : 0;
      if (kartModel) {
        const m = motion.update(f, dtSeconds);
        kartRoot.position.set(f.x, KART_Y + hop, f.z);
        kartRoot.rotation.y = f.heading + f.driftSlide + Math.PI; // el modelo mira a -Z
        kartTilt.rotation.set(m.pitch, 0, m.roll);
        kartTilt.position.y = m.bounce;
        setKartPose(kartModel, { steer: -f.steer, wheelSpin: f.wheelSpin });
        kartRoot.updateMatrixWorld(true);
        fx?.update(f.drifting, f.driftLevel, f.boosting, dtSeconds);
      }
      chase.update(f, dtSeconds);
      ink.render();
    },
  };
}
