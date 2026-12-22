import * as THREE from 'three';
import type { CharacterId } from '../characters';
import { createInkPass } from './ink-pass';
import { createKartModel, KART_ACCENTS, setKartPose } from './kart-model';

// Vista previa del menú (C-03): el Personaje elegido girando en su kart. Vive mientras se ve la pantalla.
export interface KartPreview {
  show(id: CharacterId): void;
  dispose(): void;
}

const BACKDROP: Record<CharacterId, number> = {
  brian: 0x2f6fd6, 'miss-turbo': 0xf7c9da, nona: 0xf0a23a, salaryman: 0x8fc7c4, cangrejo: 0x7a3fd0, therian: 0x7fa6c9, sergio: 0xe0c24a, dealer: 0x7fcf8a,
};
const FRONT = THREE.MathUtils.degToRad(155); // ángulo de cámara del que se parte: de frente, un poco de costado
const SPIN = 0.55; // rad/s

export function createKartPreview(box: HTMLElement, accent: number, still: boolean, onError: () => void): KartPreview {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(2); // cuadro chico: se dibuja siempre al doble para que la tinta no se vea pixelada
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  box.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x6b6e73, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 1, far: 20 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 32), new THREE.ShadowMaterial({ opacity: 0.35 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const resize = (): void => {
    const w = Math.max(1, box.clientWidth);
    const h = Math.max(1, box.clientHeight);
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  const ink = createInkPass(renderer, scene, camera);
  const watch = new ResizeObserver(resize);
  watch.observe(box);

  let kart: THREE.Group | null = null;
  let wanted: CharacterId | null = null;
  let angle = FRONT;
  let last = performance.now();
  let raf = 0;
  const removeKart = (): void => {
    if (!kart) return;
    scene.remove(kart); // geometrías y materiales son compartidos con los karts de la Carrera
    kart.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
    kart = null;
  };
  const frame = (now: number): void => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (kart) {
      if (!still) angle += SPIN * dt;
      const dist = 3.55 * Math.max(1, 1.15 / camera.aspect); // en un cuadro angosto el kart entra igual
      camera.position.set(Math.sin(angle) * dist, 0.75 + dist * 0.2, Math.cos(angle) * dist);
      camera.lookAt(0, 0.62, 0);
      sun.position.set(Math.sin(angle - 0.6) * 6, 6, Math.cos(angle - 0.6) * 6); // la luz va con la cámara: la cara siempre se ve
      setKartPose(kart, { steer: still ? 0 : Math.sin(now / 900) * 0.6, wheelSpin: 0 });
      ink.render();
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    show(id): void {
      wanted = id;
      createKartModel({ accent: KART_ACCENTS[accent % KART_ACCENTS.length], character: id }).then((k) => {
        if (wanted !== id) return; // se eligió otro mientras cargaba, o se cerró
        removeKart();
        kart = k;
        angle = FRONT;
        scene.background = new THREE.Color(BACKDROP[id]);
        scene.add(k);
      }).catch((e) => {
        console.error(`No cargó el Personaje ${id}`, e);
        if (wanted === id) onError();
      });
    },
    dispose(): void {
      wanted = null;
      cancelAnimationFrame(raf);
      watch.disconnect();
      removeKart();
      renderer.dispose();
      renderer.forceContextLoss(); // los celulares permiten pocos contextos a la vez
      renderer.domElement.remove();
    },
  };
}
