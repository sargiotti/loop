import * as THREE from 'three';
import type { Track } from '../sim/track';
import { createTrackMesh } from './track';
import { createKartModel, KART_ACCENTS, setKartPose } from './kart-model';
import { createChaseCamera } from './camera';
import { createDriftFx } from './drift-fx';
import { createKartMotion } from './kart-motion';
import { createInkPass } from './ink-pass';
import { createItemsRender } from './items';
import type { ItemObject } from '../sim/items';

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
  nitro: boolean; // el impulso es Nitro (llama grande)
  vx: number; // m/s, velocidad en el mundo
  vz: number;
  speed: number; // m/s hacia adelante (con signo)
  yawRate: number; // rad/s (+ = izquierda)
  accelLong: number; // m/s²
  impact: number; // m/s, último choque (decae)
  offTrack: boolean;
  spinAngle: number; // rad visuales del Trompo (se suman al rumbo de render)
  spinHop: number; // m de salto visual del Trompo
  spinning: boolean;
}

export interface RenderScene {
  // `frames[i]` = kart i, armado desde fuera (sim local o snapshots); `focus` = kart que sigue la cámara.
  render(frames: KartFrame[], focus: number, dtSeconds: number, boxes?: boolean[], objects?: ItemObject[]): void;
}

const KART_Y = 0.06; // tope del asfalto de la Pista de Sculta
const HOP_HEIGHT = 0.25; // m, salto visual al entrar al Derrape
const HOP_TIME = 0.22; // s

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
  const chase = createChaseCamera(camera);
  const ink = createInkPass(renderer, scene, camera);

  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(5, 10, 7);
  scene.add(sun);

  const itemsFx = createItemsRender(scene, track);
  void createTrackMesh().then((mesh) => scene.add(mesh));
  // Un slot por kart. root: posición y rumbo; tilt: roll/pitch/rebote (peso visual); dentro va el modelo.
  interface KartSlot {
    root: THREE.Group;
    tilt: THREE.Group;
    motion: ReturnType<typeof createKartMotion>;
    model: THREE.Group | null;
    fx: ReturnType<typeof createDriftFx> | null;
    wasDrifting: boolean;
    hopT: number; // >= HOP_TIME: sin salto
  }
  const slots: KartSlot[] = [];
  function addSlot(i: number): void {
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);
    scene.add(root);
    const slot: KartSlot = { root, tilt, motion: createKartMotion(), model: null, fx: null, wasDrifting: false, hopT: HOP_TIME };
    slots.push(slot);
    void createKartModel({ accent: KART_ACCENTS[i % KART_ACCENTS.length] }).then((k) => {
      slot.model = k;
      tilt.add(k);
      slot.fx = createDriftFx(scene, k);
    });
  }

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  return {
    render(frames: KartFrame[], focus: number, dtSeconds: number, boxes: boolean[] = [], objects: ItemObject[] = []): void {
      itemsFx.update(boxes, dtSeconds);
      itemsFx.updateObjects(objects, dtSeconds, frames);
      while (slots.length < frames.length) addSlot(slots.length);
      slots.forEach((slot, i) => {
        const f = frames[i];
        slot.root.visible = !!f;
        if (!f) return;
        if (f.drifting && !slot.wasDrifting) slot.hopT = 0;
        slot.wasDrifting = f.drifting;
        slot.hopT += dtSeconds;
        const hop = slot.hopT < HOP_TIME ? HOP_HEIGHT * Math.sin((Math.PI * slot.hopT) / HOP_TIME) : 0;
        if (!slot.model) return;
        const m = slot.motion.update(f, dtSeconds);
        slot.root.position.set(f.x, KART_Y + hop + f.spinHop, f.z);
        slot.root.rotation.y = f.heading + f.driftSlide + f.spinAngle + Math.PI; // el modelo mira a -Z
        slot.tilt.rotation.set(m.pitch, 0, m.roll);
        slot.tilt.position.y = m.bounce;
        setKartPose(slot.model, { steer: -f.steer, wheelSpin: f.wheelSpin });
        slot.root.updateMatrixWorld(true);
        slot.fx?.update(f.drifting, f.driftLevel, f.boosting, dtSeconds, f.nitro);
      });
      const fo = frames[focus];
      if (fo) chase.update(fo, dtSeconds);
      ink.render();
    },
  };
}
