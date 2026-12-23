import * as THREE from 'three';
import { queryTrack } from '../sim/track';
import type { Track } from '../sim/track';
import { createTrackMesh } from './track';
import { CHARACTERS } from '../characters';
import type { CharacterId } from '../characters';
import { createKartModel, KART_ACCENTS, setKartPose, WHEEL_NAMES } from './kart-model';
import type { KartPose } from './kart-model';
import { createContactShadow, KART_ORDER } from './contact-shadow';
import { createRoadPoint, createRoadSurface } from './road-surface';
import { createChaseCamera } from './camera';
import { createFlame } from './drift-fx';
import { createWheelFx, createWheelTrail } from './wheel-fx';
import type { WheelTrail } from './wheel-fx';
import { createHitFx } from './hit-fx';
import { createRiderActs } from './rider-acts';
import { createKartMotion } from './kart-motion';
import { createWindLines } from './rush';
import type { Rush } from './rush';
import { createInkPass } from './ink-pass';
import { LOOKS } from './light-pass';
import { createItemsRender } from './items';
import { createStunts } from './stunts';
import type { Stunts } from './stunts';
import { createKuroScenery } from './kuro-scenery';
import { createBahiaScenery } from './bahia-scenery';
import { createIslaScenery } from './isla-scenery';
import { createScenery } from './scenery';
import { dressRoad } from './road-floor';
import { cryptLayout } from './crypt-vault';
import type { Scenery } from './scenery';
import type { ItemKind, ItemObject } from '../sim/items';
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
  vy: number; // m/s, vertical (Pistas 3D)
  speed: number; // m/s hacia adelante (con signo)
  yawRate: number; // rad/s (+ = izquierda)
  accelLong: number; // m/s²
  impact: number; // m/s, último choque (decae)
  offTrack: boolean;
  spinAngle: number; // rad visuales del Trompo (se suman al rumbo de render)
  spinHop: number; // m de salto visual del Trompo
  spinning: boolean;
  trick: number; // 0..1 de la pirueta en curso, con el signo del lado (0 = ninguna)
  // Pistas 3D.
  y: number; // altura del kart
  pitch: number; // rad: inclinación del suelo a lo largo (+ = morro arriba)
  roll: number; // rad: inclinación lateral del suelo (+ = lado derecho arriba)
  airborne: boolean;
  branch: number; // rama de la Pista (para la cámara)
  hint: number;
  item: ItemKind | null; // Ítem listo para usar
  respawning: boolean; // en la penalización de reaparición: parpadea
  rush?: Rush; // solo el kart que sigue la cámara: velocidad a tope sostenida
}

export interface RenderScene {
  // `frames[i]` = kart i, armado desde fuera (sim local o snapshots); `focus` = kart que sigue la cámara.
  render(frames: KartFrame[], focus: number, dtSeconds: number, boxes?: boolean[], objects?: ItemObject[], raceTime?: number): void;
  // Cambia de Pista (Torneo con varias Pistas): reemplaza la malla de la carretera y las Cajas.
  setCharacters(ids: readonly CharacterId[]): void; // Personaje de cada kart; se llama antes de cada Carrera
  setTrack(id: string, track: Track): void;
  // Empieza otra Carrera: borra lo que quedó en el piso.
  restart(): void;
  // Todo lo de la Pista actual cargó (o falló, con el error en consola) y los shaders ya están compilados.
  ready(): boolean;
  progress(): number; // 0..1, por etapas de carga
}

// Parte de la barra de carga que ocupa cada etapa. `warm`: precompilado de shaders.
const LOAD_WEIGHTS = { mesh: 0.15, scenery: 0.45, karts: 0.25, items: 0.05, warm: 0.1 };

// Después del próximo dibujado del navegador: armar la Pista bloquea, y antes tiene que verse la pantalla de carga.
const nextPaint = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

const TILT_RATE = 25; // 1/s: el kart copia la inclinación del suelo
const TILT_RATE_AIR = 5; // 1/s
const SHADOW_REACH = 1.2; // m del centro del kart a cada punta de la sombra de contacto
const LIFT_RATE = 12; // 1/s: suavizado de la altura del asfalto al cambiar de rama o pisar un pad
const HOP_HEIGHT = 0.25; // m, salto visual al entrar al Derrape
const TRICK_ROLL = 0.5; // rad de vuelco en la mitad de la pirueta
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
  let road = createRoadSurface(trackId, initialTrack); // altura visual del suelo
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.maxPixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  parent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87ceeb);

  const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.3, // con 1, en los peraltes la esquina de la pantalla cortaba el asfalto; con 0.1 la profundidad no alcanza a 400 m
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
  // Depuración (capturas): `?top=<m>` mira desde arriba, a esa altura sobre el kart (norte arriba).
  const topView = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get('top')) : 0;
  // `?cam=x,y,z,hx,hy,hz`: cámara fija en ese punto, mirando al otro.
  const fixedCam = import.meta.env.DEV ? (new URLSearchParams(location.search).get('cam')?.split(',').map(Number) ?? null) : null;
  const probe = import.meta.env.DEV && new URLSearchParams(location.search).has('perf') ? createPerfProbe(renderer) : null;
  if (probe) (window as unknown as { __scene: THREE.Scene }).__scene = scene;
  const ink = createInkPass(renderer, scene, camera);
  if (probe) (window as unknown as { __ink: unknown }).__ink = ink;

  const ambient = new THREE.AmbientLight(0xffffff, 0.6);
  scene.add(ambient);
  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 0); // cielo y suelo: la enciende cada Pista
  scene.add(hemi);
  const rim = new THREE.DirectionalLight(0xffffff, 0); // contraluz sin sombra
  scene.add(rim, rim.target);
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(5, 10, 7);
  scene.add(sun);

  const itemsFx = createItemsRender(scene, track);
  const wind = createWindLines(scene, camera);
  const wheelFx = createWheelFx(scene);
  const hitFx = createHitFx(scene);
  const riderActs = createRiderActs();
  let trackMesh: THREE.Group | null = null;
  let trackToken = 0;
  let scenery: Scenery | null = null;
  let stunts: Stunts | null = null; // rampas y Peligros
  const loaded = { mesh: 0, scenery: 0 }; // 0..1 por etapa; 1 también si falló
  let hasScenery = false; // la Pista lleva ambientación
  let settled = false; // cargó todo: el frame siguiente precompila (así se ve la barra antes del congelamiento)
  let warmed = false;
  const loadTrack = (id: string): void => {
    hitFx.setTheme(id);
    ink.look = id === 'kuro-city' ? LOOKS.kuro : id === 'bahia-coral' ? LOOKS.bahia : id === 'isla-viaje' ? LOOKS.isla : id === 'nave-quemada' ? LOOKS.nave : LOOKS.base;
    const token = ++trackToken;
    warmed = settled = false;
    hasScenery = id !== 'test-loop';
    loaded.mesh = 0;
    loaded.scenery = hasScenery ? 0 : 1;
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
    if (stunts) {
      scene.remove(stunts.group);
      stunts.dispose();
      stunts = null;
    }
    scene.background = new THREE.Color(id === 'test-loop' ? 0x87ceeb : 0x4a5560);
    const current = (): boolean => token === trackToken; // false: se cambió de Pista mientras cargaba
    const loadMesh = async (): Promise<void> => {
      const mesh = await createTrackMesh(id, track);
      if (!current()) return;
      trackMesh = mesh;
      scene.add(mesh);
      if (id === 'nave-quemada') dressRoad(mesh, cryptLayout(track).candles);
      const st = await createStunts(id, track);
      if (!current()) return st?.dispose();
      stunts = st;
      if (st) scene.add(st.group);
    };
    const loadScenery = async (): Promise<void> => {
      const sc = await (id === 'kuro-city' ? createKuroScenery : id === 'bahia-coral' ? createBahiaScenery : id === 'isla-viaje' ? createIslaScenery : createScenery)(track, { scene, ambient, hemi, sun, rim, renderer }, (k) => {
        if (current()) loaded.scenery = k * 0.9; // el resto: armar la ambientación
      });
      if (!current()) {
        sc.dispose();
        return;
      }
      scenery = sc;
      scene.add(sc.group);
      probe?.mark('scenery');
    };
    // Si algo falla, se registra y se corre con lo que haya: la carga siempre termina.
    void (async () => {
      await nextPaint();
      if (!current()) return;
      await loadMesh().catch((e) => console.error(`No cargó la Pista ${id}`, e));
      if (!current()) return;
      loaded.mesh = 1;
      if (!hasScenery) return;
      await loadScenery().catch((e) => console.error(`No cargó la ambientación de ${id}`, e));
      if (current()) loaded.scenery = 1;
    })();
  };
  loadTrack(trackId);
  // Un slot por kart. root: posición y rumbo; tilt: inclinación del suelo; dentro va el modelo, que mueve chasis y ruedas.
  interface KartSlot {
    root: THREE.Group;
    tilt: THREE.Group;
    motion: ReturnType<typeof createKartMotion>;
    model: THREE.Group | null;
    character: CharacterId | null; // el del modelo cargado o en camino
    loading: boolean; // el modelo todavía no cargó ni falló
    flame: ReturnType<typeof createFlame> | null;
    rear: { node: THREE.Object3D; trail: WheelTrail }[]; // ruedas traseras
    wasDrifting: boolean;
    hopT: number; // >= HOP_TIME: sin salto
    shadow: boolean; // el modelo proyecta sombra
    pitch: number; // inclinación del suelo suavizada
    roll: number;
    lift: number; // altura del asfalto sobre la superficie de la sim, suavizada (NaN: sin iniciar)
    contact: ReturnType<typeof createContactShadow>;
    wheels: number[]; // x, z de cada rueda en el modelo
    ground: number[]; // altura del piso bajo cada rueda respecto del plano del kart
    pose: KartPose;
  }
  const here = createRoadPoint(); // suelo bajo el kart y bajo una rueda (reutilizados: sin allocations por frame)
  const under = createRoadPoint();
  const slots: KartSlot[] = [];
  function addSlot(i: number): void {
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);
    scene.add(root);
    const slot: KartSlot = {
      root, tilt, motion: createKartMotion(), model: null, character: null, loading: true, flame: null, rear: [], wasDrifting: false, hopT: HOP_TIME, shadow: true, pitch: 0, roll: 0,
      lift: NaN, contact: createContactShadow(scene), wheels: [], ground: [0, 0, 0, 0], pose: { steer: 0, wheelSpin: 0 },
    };
    slots.push(slot);
    loadKart(slot, i);
  }
  let characters: readonly CharacterId[] = CHARACTERS;
  const cast: (CharacterId | null)[] = []; // Personaje de cada slot
  function loadKart(slot: KartSlot, i: number): void {
    const character = characters[i] ?? CHARACTERS[i % CHARACTERS.length];
    slot.loading = true;
    slot.character = cast[i] = character;
    warmed = settled = false;
    if (slot.model) {
      slot.tilt.remove(slot.model); // cambió de Personaje: geometrías y materiales son compartidos, solo se va el esqueleto
      slot.model.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
      slot.model = slot.flame = null; slot.shadow = true;
      slot.rear.length = slot.wheels.length = 0;
    }
    createKartModel({ accent: KART_ACCENTS[i % KART_ACCENTS.length], character }).then((k) => {
      if (slot.character !== character) return; // mientras cargaba se eligió otro
      slot.model = k;
      slot.tilt.add(k);
      slot.flame = createFlame(k);
      for (const name of ['wheel_rl', 'wheel_rr']) slot.rear.push({ node: k.getObjectByName(name)!, trail: createWheelTrail() });
      for (const name of WHEEL_NAMES) {
        const p = k.getObjectByName(name)!.position;
        slot.wheels.push(p.x, p.z);
      }
      k.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.renderOrder = KART_ORDER; // después de las sombras de contacto
      });
    }).catch((e) => console.error(`No cargó el kart ${i + 1}`, e)).finally(() => {
      if (slot.character === character) slot.loading = false;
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

  const kartsLoaded = (): number => (slots.length ? slots.filter((s) => !s.loading).length / slots.length : 0);
  const allLoaded = (): boolean => loaded.mesh === 1 && loaded.scenery === 1 && kartsLoaded() === 1 && itemsFx.loaded();

  let clock = 0;
  return {
    ready: () => warmed,
    progress(): number {
      const w = LOAD_WEIGHTS;
      const sc = hasScenery ? w.scenery : 0;
      const sum = loaded.mesh * w.mesh + loaded.scenery * sc + kartsLoaded() * w.karts + (itemsFx.loaded() ? w.items : 0) + (warmed ? w.warm : 0);
      return sum / (w.mesh + sc + w.karts + w.items + w.warm);
    },
    setCharacters(ids): void {
      characters = ids;
      slots.forEach((slot, i) => {
        if (ids[i] && slot.character !== ids[i]) loadKart(slot, i);
      });
    },
    setTrack(id: string, t: Track): void {
      track = t;
      itemsFx.setTrack(t);
      road = createRoadSurface(id, t);
      slots.forEach((slot, i) => {
        slot.lift = NaN;
        if (!slot.model && !slot.loading) loadKart(slot, i); // había fallado: se vuelve a intentar
      });
      wheelFx.clear();
      hitFx.clear();
      riderActs.clear();
      loadTrack(id);
    },
    restart(): void {
      wheelFx.clear();
      hitFx.clear();
      riderActs.clear();
    },
    render(frames: KartFrame[], focus: number, dtSeconds: number, boxes: boolean[] = [], objects: ItemObject[] = [], raceTime = 0): void {
      clock += dtSeconds;
      itemsFx.update(boxes, dtSeconds, camera);
      itemsFx.updateObjects(objects, dtSeconds, frames);
      while (slots.length < frames.length) addSlot(slots.length);
      riderActs.update(frames, cast, dtSeconds);
      let land = 0; // aterrizaje del kart que sigue la cámara
      slots.forEach((slot, i) => {
        const f = frames[i];
        slot.root.visible = !!f && !(f.respawning && Math.floor(clock * 8) % 2 === 0);
        slot.contact.hide();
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
        road.at(here, f.branch, f.hint, f.x, f.z);
        // Inclinación del suelo dibujado (en el aire, la de la trayectoria), suavizada: rápido al pisar, más lento en el aire.
        const grounded = !f.airborne && here.ok;
        const hx = Math.sin(f.heading);
        const hz = Math.cos(f.heading);
        const pitch = grounded ? Math.atan(here.gx * hx + here.gz * hz) : f.pitch;
        const roll = grounded ? Math.atan(here.gz * hx - here.gx * hz) : f.roll;
        const k = 1 - Math.exp(-(grounded ? TILT_RATE : TILT_RATE_AIR) * dtSeconds);
        slot.pitch += (pitch - slot.pitch) * k;
        slot.roll += (roll - slot.roll) * k;
        slot.lift = Number.isNaN(slot.lift) ? here.lift : slot.lift + (here.lift - slot.lift) * (1 - Math.exp(-LIFT_RATE * dtSeconds));
        const y = f.y + slot.lift + hop + f.spinHop + (f.trick ? Math.sin(Math.PI * Math.abs(f.trick)) * 0.45 : 0);
        // Pirueta del truco: una vuelta completa, volcado hacia ese lado.
        const tp = Math.abs(f.trick);
        const turn = Math.sign(f.trick) * tp * tp * (3 - 2 * tp) * 2 * Math.PI;
        const slide = f.driftSlide + f.spinAngle + turn;
        const facing = f.heading + slide; // rumbo visual
        slot.root.position.set(f.x, y, f.z);
        slot.root.rotation.y = facing + Math.PI; // el modelo mira a -Z
        // La inclinación viene en el rumbo del kart: se pasa al rumbo visual (Derrape y Trompo); si no, las ruedas se
        // hunden en las rampas y los peraltes. `along` y `right`: pendientes hacia adelante y hacia la derecha.
        const along = Math.tan(slot.pitch) * Math.cos(slide) - Math.tan(slot.roll) * Math.sin(slide);
        const right = Math.tan(slot.roll) * Math.cos(slide) + Math.tan(slot.pitch) * Math.sin(slide);
        const tiltX = Math.atan(along);
        slot.tilt.rotation.set(tiltX, 0, Math.atan(right * Math.cos(tiltX)) + Math.sign(f.trick) * Math.sin(Math.PI * tp) * TRICK_ROLL);
        // Piso bajo cada rueda, medido perpendicular al plano del kart. Solo el kart de la cámara busca el suelo de cada una.
        const flatten = 1 / Math.sqrt(1 + along * along + right * right);
        const fx = Math.sin(facing);
        const fz = Math.cos(facing);
        for (let w = 0; w < 4; w++) {
          if (i !== focus) {
            slot.ground[w] = here.ok ? (here.y - y) * flatten : -1;
            continue;
          }
          const r = slot.wheels[w * 2]; // m a la derecha
          const a = -slot.wheels[w * 2 + 1]; // m hacia adelante
          road.at(under, f.branch, f.hint, f.x + fx * a - fz * r, f.z + fz * a + fx * r);
          slot.ground[w] = under.ok ? (under.y - (y + along * a + right * r)) * flatten : -1;
        }
        const m = slot.motion.update(f, dtSeconds, f.y + here.lift - here.y, slot.ground);
        if (i === focus) land = m.land;
        slot.pose.steer = -f.steer;
        slot.pose.wheelSpin = f.wheelSpin;
        slot.pose.wheels = m.wheels;
        slot.pose.chassis = m;
        slot.pose.act = riderActs.act(i);
        setKartPose(slot.model, slot.pose);
        if (slot.root.visible) {
          const height = y - here.y;
          let slope = here.gx * fx + here.gz * fz;
          if (i === focus && here.ok) {
            // En un cambio de pendiente, la mancha se apoya en el suelo de sus dos puntas; si no, el asfalto la corta.
            road.at(under, f.branch, f.hint, f.x + fx * SHADOW_REACH, f.z + fz * SHADOW_REACH);
            const front = under.ok ? under.y : here.y + slope * SHADOW_REACH;
            road.at(under, f.branch, f.hint, f.x - fx * SHADOW_REACH, f.z - fz * SHADOW_REACH);
            const rear = under.ok ? under.y : here.y - slope * SHADOW_REACH;
            slope = (front - rear) / (2 * SHADOW_REACH);
            here.y = Math.max(here.y, (front + rear) / 2);
          }
          const slopeX = Math.atan(slope);
          const slopeZ = Math.atan((here.gz * fx - here.gx * fz) * Math.cos(slopeX));
          slot.contact.update(f.x, f.z, here, height, facing + Math.PI, slopeX, slopeZ);
        }
        slot.root.updateMatrixWorld(true);
        for (let r = 0; r < slot.rear.length; r++) {
          const { node, trail } = slot.rear[r];
          wheelFx.wheel(trail, f, road, node, slot.tilt.matrixWorld.elements, grounded && hop < 0.03, dtSeconds);
        }
        slot.flame?.update(f.boosting, dtSeconds, f.nitro, camera.position);
      });
      wheelFx.update(dtSeconds);
      const fo = frames[focus];
      focusFrame = fo ?? null;
      if (fo) chase.update(fo, dtSeconds, land);
      hitFx.update(frames, dtSeconds, camera);
      wind.update(fo?.rush, fo?.vx ?? 0, fo?.vy ?? 0, fo?.vz ?? 0, dtSeconds);
      if (topView > 0 && fo) {
        camera.position.set(fo.x, fo.y + topView, fo.z + 0.01);
        camera.lookAt(fo.x, fo.y, fo.z);
      }
      if (fixedCam) {
        camera.position.set(fixedCam[0], fixedCam[1], fixedCam[2]);
        camera.lookAt(fixedCam[3], fixedCam[4], fixedCam[5]);
        camera.updateMatrixWorld();
      }
      stunts?.update(raceTime, dtSeconds);
      if (fixedCam && scenery) scenery.update(dtSeconds, fixedCam[0], fixedCam[1] - 2, fixedCam[2], frames); // DEV: la atmósfera, desde la cámara
      else if (fo && scenery) scenery.update(dtSeconds, fo.x, fo.y, fo.z, frames);
      if (!warmed && !settled) {
        settled = allLoaded();
      } else if (!warmed) {
        warmed = true;
        warmUp();
        probe?.mark('warm');
        // Depuración: `?clearance` revisa que ninguna malla visible entre al volumen de paso (resultado en window.__clearance).
        if (import.meta.env.DEV && new URLSearchParams(location.search).has('clearance') && trackMesh) {
          const roots = [trackMesh, ...(scenery ? [scenery.group] : []), ...(stunts ? stunts.group.children.filter((o) => !['ramp', 'pendulum', 'truck', 'hazard-lines', 'bell-shadow'].includes(o.name)) : [])];
          void import('./clearance').then(({ createClearanceCheck }) => {
            const t0 = performance.now();
            const hits = createClearanceCheck(track).check(roots, (o) => ['sky', 'gores', 'brazier', 'terrain-under', 'haz', 'cascada'].includes(o.name) || !!o.userData.isOutline, 400);
            (window as unknown as { __clearance: unknown }).__clearance = { ms: Math.round(performance.now() - t0), hits };
            console.info('clearance', hits.length, hits);
          });
        }
      }
      if (!warmed) return; // la pantalla de carga tapa todo: no se gasta en dibujar una Pista a medias
      probe?.begin();
      ink.render();
      probe?.end(fo?.x ?? 0, fo?.z ?? 0);
    },
  };
}
