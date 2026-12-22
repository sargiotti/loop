import * as THREE from 'three';
import { CHARACTERS, isCharacter } from '../characters';
import { createInkPass } from './ink-pass';
import { actHand } from './rider-acts';
import type { ActKind, RiderAct } from './rider-acts';
import { countTriangles, createKartModel, setKartPose } from './kart-model';

// Visor temporal (?kart): solo el kart sobre un piso gris, cámara orbitando.
export async function startKartViewer(parent: HTMLElement): Promise<void> {
  // ?kart&cam=<grados>: cámara fija en ese ángulo (para capturas).
  const cam = new URLSearchParams(location.search).get('cam');
  const dist = Number(new URLSearchParams(location.search).get('dist') ?? 3.6);
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: cam !== null });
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

  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x6b6e73, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(3, 6, cam === null ? 5 : -6);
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

  // Piso de asfalto gris para ver la sombra del kart.
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(6, 48),
    new THREE.MeshLambertMaterial({ color: 0x4a4d52 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // ?bg=<hex>&y=<m>: fondo liso y altura a la que mira (retratos del menú, tools/retratos.mjs).
  const query = new URLSearchParams(location.search);
  const bg = query.get('bg');
  if (bg) {
    scene.background = new THREE.Color(`#${bg}`);
    floor.visible = false;
  }
  const lookY = Number(query.get('y') ?? 0);

  const ink = createInkPass(renderer, scene, camera);
  const who = new URLSearchParams(location.search).get('char'); // ?kart&char=brian
  const kart = await createKartModel({ character: isCharacter(who) ? who : CHARACTERS[0] });
  scene.add(kart);
  console.log(`kart: ${countTriangles(kart)} triangles`);

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  // ?act=<gesto>&p=<s>&side=-1&dir=<grados del rival>: un gesto congelado (para capturas).
  const act: RiderAct | undefined = query.has('act') ? { side: query.get('side') === '-1' ? -1 : 1, w: Number(query.get('w') ?? 1), hand: [0, 0, 0], look: 0, prop: ['point', 'wave', 'cheer'].includes(query.get('act')!) ? 1 : 0, aim: query.get('act') === 'cheer' ? 0 : 1, swing: 0 } : undefined;
  if (act) {
    const dir = query.has('dir') ? THREE.MathUtils.degToRad(Number(query.get('dir'))) : null;
    actHand(query.get('act') as ActKind, Number(query.get('p') ?? 0.4), act.side, dir === null ? 0 : Math.sin(dir), dir === null ? 0 : Math.cos(dir), act.hand);
    act.look = dir === null ? 0 : -THREE.MathUtils.clamp(dir, -1.05, 1.05);
  }

  function frame(now: number): void {
    const t = cam === null ? now / 1000 : 0;
    const a = cam === null ? t * 0.3 : THREE.MathUtils.degToRad(Number(cam));
    camera.position.set(Math.sin(a) * dist, 0.45 + dist * 0.32, Math.cos(a) * dist);
    if (lookY) camera.position.y = lookY + 0.08;
    camera.lookAt(0, lookY || (cam === null ? 0.45 : dist < 2 ? 0.8 : 0.6), 0.1);
    setKartPose(kart, { steer: cam === null ? Math.sin(t * 1.2) : Number(new URLSearchParams(location.search).get('steer') ?? 0), wheelSpin: t * 6, act });
    ink.render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
