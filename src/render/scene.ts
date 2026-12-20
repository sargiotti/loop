import * as THREE from 'three';
import { queryTrack } from '../sim/track';
import type { Track } from '../sim/track';
import { createTrackMesh } from './track';
import { createKartModel, KART_ACCENTS, setKartPose } from './kart-model';
import { createChaseCamera } from './camera';
import { createDriftFx } from './drift-fx';
import { createKartMotion } from './kart-motion';
import { createInkPass } from './ink-pass';
import { createItemsRender } from './items';
import { createScenery, dressRoad } from './scenery';
import type { Scenery } from './scenery';
import type { ItemObject } from '../sim/items';
import { quality } from './quality';
import { createPerfProbe } from './perf-probe';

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
  // Pistas 3D.
  y: number; // altura del kart
  pitch: number; // rad: inclinación del suelo a lo largo (+ = morro arriba)
  roll: number; // rad: inclinación lateral del suelo (+ = lado derecho arriba)
  airborne: boolean;
  branch: number; // rama de la Pista (para la cámara)
  hint: number;
  respawning: boolean; // en la penalización de reaparición: parpadea
}

export interface RenderScene {
  // `frames[i]` = kart i, armado desde fuera (sim local o snapshots); `focus` = kart que sigue la cámara.
  render(frames: KartFrame[], focus: number, dtSeconds: number, boxes?: boolean[], objects?: ItemObject[]): void;
  // Cambia de Pista (Torneo con varias Pistas): reemplaza la malla de la carretera y las Cajas.
  setTrack(id: string, track: Track): void;
}

const KART_Y = 0.06; // tope del asfalto de la Pista de Sculta
const HOP_HEIGHT = 0.25; // m, salto visual al entrar al Derrape
const HOP_TIME = 0.22; // s

function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
  });
}

export function createScene(parent: HTMLElement, trackId: string, initialTrack: Track): RenderScene {
  let track = initialTrack;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.maxPixelRatio));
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
  let focusFrame: KartFrame | null = null;
  // Carretera bajo la cámara, sobre la rama del kart que se sigue (no confunde los pisos de un puente).
  const floorAt = (x: number, z: number): number => {
    if (!focusFrame || track.flat) return -Infinity;
    const q = queryTrack(track, x, z, focusFrame.hint, focusFrame.branch);
    return q.hole || Math.abs(q.lateral) > q.w / 2 + 4 ? -Infinity : q.y;
  };
  const chase = createChaseCamera(camera, floorAt);
  // Depuración: `?perf` mide cada render (frames lentos y programas de shader nuevos) en window.__perf.
  const probe = import.meta.env.DEV && new URLSearchParams(location.search).has('perf') ? createPerfProbe(renderer) : null;
  if (probe) (window as unknown as { __scene: THREE.Scene }).__scene = scene;
  const ink = createInkPass(renderer, scene, camera);

  const ambient = new THREE.AmbientLight(0xffffff, 0.6);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(5, 10, 7);
  scene.add(sun);

  const itemsFx = createItemsRender(scene, track);
  let trackMesh: THREE.Group | null = null;
  let trackToken = 0;
  let scenery: Scenery | null = null;
  let sceneryPending = false; // la Pista lleva ambientación y todavía no cargó
  let warmed = false;
  const loadTrack = (id: string): void => {
    const token = ++trackToken;
    warmed = false;
    sceneryPending = id === 'nave-quemada';
    if (scenery) {
      scene.remove(scenery.group);
      scenery.dispose(); // vuelve las luces y la niebla a los valores por defecto
      scenery = null;
    }
    if (trackMesh) {
      scene.remove(trackMesh);
      if (trackMesh.userData.procedural) disposeTree(trackMesh); // el GLB cacheado no se libera
    }
    trackMesh = null;
    scene.background = new THREE.Color(id === 'test-loop' ? 0x87ceeb : 0x4a5560);
    void createTrackMesh(id, track).then((mesh) => {
      if (token !== trackToken) return; // se cambió de Pista mientras cargaba
      trackMesh = mesh;
      scene.add(mesh);
      if (id !== 'nave-quemada') return;
      dressRoad(mesh);
      void createScenery(track, { scene, ambient, sun, renderer }).then((sc) => {
        if (token !== trackToken) {
          sc.dispose();
          return;
        }
        scenery = sc;
        sceneryPending = false;
        scene.add(sc.group);
        probe?.mark('scenery');
      });
    });
  };
  loadTrack(trackId);
  // Un slot por kart. root: posición y rumbo; tilt: roll/pitch/rebote (peso visual); dentro va el modelo.
  interface KartSlot {
    root: THREE.Group;
    tilt: THREE.Group;
    motion: ReturnType<typeof createKartMotion>;
    model: THREE.Group | null;
    fx: ReturnType<typeof createDriftFx> | null;
    wasDrifting: boolean;
    hopT: number; // >= HOP_TIME: sin salto
    shadow: boolean; // el modelo proyecta sombra
    pitch: number; // inclinación del suelo suavizada
    roll: number;
  }
  const slots: KartSlot[] = [];
  function addSlot(i: number): void {
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);
    scene.add(root);
    const slot: KartSlot = { root, tilt, motion: createKartMotion(), model: null, fx: null, wasDrifting: false, hopT: HOP_TIME, shadow: true, pitch: 0, roll: 0 };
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

  // Precompila todos los shaders (color, normales de la tinta y sombras) y sube las texturas al terminar de cargar
  // la Pista: un render con todo visible y sin frustum culling, más una muestra de cada objeto de Ítem. Sin esto,
  // cada material que entra en cámara por primera vez compila su programa en plena Carrera (tirones de 200-600 ms).
  const warmUp = (): void => {
    const sample = itemsFx.sample();
    if (focusFrame) sample.position.set(focusFrame.x, focusFrame.y, focusFrame.z);
    scene.add(sample);
    const saved: [THREE.Object3D, boolean, boolean][] = [];
    scene.traverse((o) => {
      saved.push([o, o.visible, o.frustumCulled]);
      o.visible = true;
      o.frustumCulled = false;
    });
    ink.render();
    for (const [o, v, f] of saved) {
      o.visible = v;
      o.frustumCulled = f;
    }
    scene.remove(sample);
  };

  let clock = 0;
  return {
    setTrack(id: string, t: Track): void {
      track = t;
      itemsFx.setTrack(t);
      loadTrack(id);
    },
    render(frames: KartFrame[], focus: number, dtSeconds: number, boxes: boolean[] = [], objects: ItemObject[] = []): void {
      clock += dtSeconds;
      itemsFx.update(boxes, dtSeconds);
      itemsFx.updateObjects(objects, dtSeconds, frames);
      while (slots.length < frames.length) addSlot(slots.length);
      slots.forEach((slot, i) => {
        const f = frames[i];
        slot.root.visible = !!f && !(f.respawning && Math.floor(clock * 8) % 2 === 0);
        if (!f) return;
        if (f.drifting && !slot.wasDrifting) slot.hopT = 0;
        slot.wasDrifting = f.drifting;
        slot.hopT += dtSeconds;
        const hop = slot.hopT < HOP_TIME ? HOP_HEIGHT * Math.sin((Math.PI * slot.hopT) / HOP_TIME) : 0;
        if (!slot.model) return;
        // Móvil: solo el kart propio proyecta sombra.
        const wantShadow = !quality.ownShadowsOnly || i === focus;
        if (slot.shadow !== wantShadow) {
          slot.shadow = wantShadow;
          slot.model.traverse((o) => {
            if ((o as THREE.Mesh).isMesh) o.castShadow = wantShadow;
          });
        }
        const m = slot.motion.update(f, dtSeconds);
        // La inclinación del suelo se suaviza (rápido al pisar, más lento en el aire).
        const k = 1 - Math.exp(-(f.airborne ? 5 : 14) * dtSeconds);
        slot.pitch += (f.pitch - slot.pitch) * k;
        slot.roll += (f.roll - slot.roll) * k;
        slot.root.position.set(f.x, KART_Y + f.y + hop + f.spinHop, f.z);
        slot.root.rotation.y = f.heading + f.driftSlide + f.spinAngle + Math.PI; // el modelo mira a -Z
        slot.tilt.rotation.set(m.pitch + slot.pitch, 0, m.roll + slot.roll);
        slot.tilt.position.y = m.bounce;
        setKartPose(slot.model, { steer: -f.steer, wheelSpin: f.wheelSpin });
        slot.root.updateMatrixWorld(true);
        slot.fx?.update(f.drifting, f.driftLevel, f.boosting, dtSeconds, f.nitro);
      });
      const fo = frames[focus];
      focusFrame = fo ?? null;
      if (fo) chase.update(fo, dtSeconds);
      if (fo && scenery) scenery.update(dtSeconds, fo.x, fo.y, fo.z);
      if (!warmed && trackMesh && !sceneryPending && slots.length > 0 && slots.every((sl) => sl.model && sl.fx)) {
        warmed = true;
        warmUp();
        probe?.mark('warm');
        // Depuración: `?clearance` revisa que ninguna malla visible entre al volumen de paso (resultado en window.__clearance).
        if (import.meta.env.DEV && new URLSearchParams(location.search).has('clearance') && trackMesh) {
          const roots = [trackMesh, ...(scenery ? [scenery.group] : [])];
          void import('./clearance').then(({ createClearanceCheck }) => {
            const t0 = performance.now();
            const hits = createClearanceCheck(track).check(roots, (o) => ['sky', 'gores', 'brazier', 'terrain-under'].includes(o.name) || !!o.userData.isOutline, 400);
            (window as unknown as { __clearance: unknown }).__clearance = { ms: Math.round(performance.now() - t0), hits };
            console.info('clearance', hits.length, hits);
          });
        }
      }
      probe?.begin();
      ink.render();
      probe?.end(fo?.x ?? 0, fo?.z ?? 0);
    },
  };
}
