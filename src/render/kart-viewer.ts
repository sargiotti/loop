import * as THREE from 'three';
import { countTriangles, createKartModel, setKartPose } from './kart-model';

// Visor temporal (?kart): solo el kart sobre un piso gris, cámara orbitando.
export async function startKartViewer(parent: HTMLElement): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  parent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb8bcc2);
  const camera = new THREE.PerspectiveCamera(
    45, window.innerWidth / window.innerHeight, 0.1, 100);

  scene.add(new THREE.AmbientLight(0xffffff, 0.7));
  const sun = new THREE.DirectionalLight(0xffffff, 1.1);
  sun.position.set(4, 8, 5);
  scene.add(sun);

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(6, 32),
    new THREE.MeshLambertMaterial({ color: 0x8c9096 }),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const kart = await createKartModel();
  scene.add(kart);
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
