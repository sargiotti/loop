import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { applyKartLook, type KartLook } from './kart-look';
import { t } from '../ui/strings';
import { countTriangles, createKartModel, setKartPose } from './kart-model';

// Visor temporal (?kart): solo el kart sobre un piso gris, cámara orbitando.
export async function startKartViewer(parent: HTMLElement): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  parent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb8bcc2);
  const camera = new THREE.PerspectiveCamera(
    45, window.innerWidth / window.innerHeight, 0.1, 100);

  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x6b6e73, 1.0));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(4, 8, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -2;
  sun.shadow.camera.right = 2;
  sun.shadow.camera.top = 2;
  sun.shadow.camera.bottom = -2;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 20;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);

  // Entorno para el look PBR (el toon no lo usa).
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  // Piso de asfalto gris para ver la sombra del kart.
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(6, 48),
    new THREE.MeshLambertMaterial({ color: 0x4a4d52 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const kart = await createKartModel();
  scene.add(kart);
  const label = document.createElement('div');
  label.style.cssText =
    'position:fixed;top:8px;left:8px;padding:4px 8px;border-radius:4px;' +
    'background:rgba(0,0,0,0.5);color:#fff;font:14px monospace;pointer-events:none;';
  document.body.appendChild(label);
  let look: KartLook = 'toon';
  const setLook = (l: KartLook): void => {
    look = l;
    applyKartLook(kart, look);
    scene.environment = look === 'pbr' ? envMap : null;
    label.textContent = t(look === 'toon' ? 'kartLookToon' : 'kartLookPbr');
  };
  setLook('toon');
  window.addEventListener('keydown', (e) => {
    if (e.key === 'l' || e.key === 'L') setLook(look === 'toon' ? 'pbr' : 'toon');
  });
  console.log(`kart: ${countTriangles(kart)} triangles`);

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  function frame(now: number): void {
    const t = now / 1000;
    const a = t * 0.3;
    camera.position.set(Math.sin(a) * 3.6, 1.6, Math.cos(a) * 3.6);
    camera.lookAt(0, 0.45, 0);
    setKartPose(kart, { steer: Math.sin(t * 1.2), wheelSpin: t * 6 });
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
