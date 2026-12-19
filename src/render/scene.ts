import * as THREE from 'three';

export interface RenderScene {
  render(kartAngle: number): void;
}

export function createScene(parent: HTMLElement): RenderScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  parent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87ceeb);

  const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.1,
    200,
  );
  camera.position.set(0, 6, 10);
  camera.lookAt(0, 0, 0);

  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(5, 10, 7);
  scene.add(sun);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ color: 0x808080 }),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const kart = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 0.6, 2),
    new THREE.MeshStandardMaterial({ color: 0xe04040 }),
  );
  kart.position.y = 0.3;
  scene.add(kart);

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  return {
    render(kartAngle: number): void {
      kart.rotation.y = kartAngle;
      renderer.render(scene, camera);
    },
  };
}
