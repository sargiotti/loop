// La punta del palo elegido, en 3D, para el menú de palo: el modelo de verdad dibujado aparte en un canvas chico, a la densidad de la pantalla.
// Solo trabaja al cambiar de palo, mientras gira hasta quedar de frente; después es una imagen quieta.
import * as THREE from 'three';
import { CLUB_INK, clubGeometry, clubMaterial, clubShell, kindOf } from './club-models';

const TURN = 0.34; // s de giro
const LENGTH = 0.62; // largo de la vara: se ve solo la punta
const INKED = 0.0026; // grosor de la tinta
// Cómo se muestra cada tipo: inclinación, giro y corrimiento al costado (asomando hacia arriba y hacia la derecha).
const POSE = { wood: [-0.42, 0.3, -0.022, 0.012], iron: [-0.4, 0.12, -0.016, 0.018], putter: [-0.5, 0.3, -0.014, 0.012] } as const;

export function createClubView(renderer: THREE.WebGLRenderer) {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d')!;
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xfff3dc, 2.6);
  key.position.set(-0.5, 0.7, 1.2);
  scene.add(new THREE.HemisphereLight(0xe6f1ff, 0xd9cfe6, 1.7), key);
  const camera = new THREE.OrthographicCamera(-0.12, 0.12, 0.12, -0.12, 0.1, 4);
  camera.position.set(0, 0, 2);
  // Al dibujar fuera de la pantalla, Three deja los colores sin pasar a sRGB.
  const direct = <M extends THREE.Material>(m: M): M => {
    const before = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => {
      before.call(m, s, r);
      s.fragmentShader = s.fragmentShader.replace('#include <colorspace_fragment>', 'gl_FragColor = sRGBTransferOETF(gl_FragColor);');
    };
    return m;
  };
  const metal = direct(clubMaterial(1));
  const ink = new THREE.MeshBasicMaterial({ color: CLUB_INK, side: THREE.BackSide });
  ink.onBeforeCompile = (s) => {
    // Un poco más atrás que el palo: solo asoma por afuera, no por las uniones.
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tgl_Position.z += 0.004 * gl_Position.w;');
  };
  const line = direct(ink);
  const roll = new THREE.Group(); // hacia dónde asoma
  const spin = new THREE.Group(); // gira sobre la vara
  scene.add(roll.add(spin));
  const made = new Map<number, THREE.Group>();
  const clubOf = (i: number): THREE.Group => {
    let c = made.get(i);
    if (!c) {
      const geo = clubGeometry(i, LENGTH, 0.98);
      const smooth = clubShell(geo);
      const [p, n] = [smooth.attributes.position, smooth.attributes.normal];
      for (let v = 0; v < p.count; v++) p.setXYZ(v, p.getX(v) + n.getX(v) * INKED, p.getY(v) + n.getY(v) * INKED, p.getZ(v) + n.getZ(v) * INKED);
      c = new THREE.Group().add(new THREE.Mesh(geo, metal), new THREE.Mesh(smooth, line));
      c.position.y = -LENGTH;
      made.set(i, c);
    }
    return c;
  };
  let target: THREE.WebGLRenderTarget | null = null;
  let bytes = new Uint8Array(0);
  let image: ImageData | null = null;
  let shown = -1;
  let from = 0;
  let dirty = false;
  const clear = new THREE.Color();

  function draw(): void {
    const size = Math.min(420, Math.round(canvas.clientWidth * Math.max(2, Math.min(3, window.devicePixelRatio)))); // en PC, al doble: la pantalla lo achica y el borde queda liso
    if (!size) return;
    if (target?.width !== size) {
      target?.dispose();
      target = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
      [canvas.width, canvas.height] = [size, size];
      bytes = new Uint8Array(size * size * 4);
      image = g.createImageData(size, size);
    }
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(clear);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, bytes);
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear, alpha);
    // Viene cabeza abajo y con el borde multiplicado por su transparencia.
    const out = image!.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const [a, b] = [((size - 1 - y) * size + x) * 4, (y * size + x) * 4];
        const cover = bytes[a + 3];
        const k = cover ? 255 / cover : 0;
        out[b] = bytes[a] * k;
        out[b + 1] = bytes[a + 1] * k;
        out[b + 2] = bytes[a + 2] * k;
        out[b + 3] = cover;
      }
    }
    g.putImageData(image!, 0, 0);
  }
  window.addEventListener('resize', () => (dirty = true));

  return {
    canvas,
    show(i: number): void {
      if (i === shown) return;
      shown = i;
      spin.clear();
      spin.add(clubOf(i));
      from = performance.now();
      dirty = true;
    },
    // `side`: con el celular parado asoma hacia la derecha; si no, hacia arriba.
    frame(now: number, side: boolean): void {
      if (!dirty || shown < 0) return;
      const t = Math.min(1, Math.max(0, (now - from) / 1000 / TURN));
      const back = 1 - t;
      roll.rotation.z = side ? -1.12 : -0.2;
      const [tilt, turn, up, across] = POSE[kindOf(shown)];
      roll.rotation.x = tilt;
      roll.position.set(side ? across : up, side ? 0.02 : 0.035 - 0.05 * back * back, 0);
      spin.rotation.y = turn + Math.PI - back * back * back * 2.6;
      draw();
      dirty = t < 1;
    },
  };
}
export type ClubView = ReturnType<typeof createClubView>;
