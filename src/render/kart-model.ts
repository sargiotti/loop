import * as THREE from 'three';

// Kart estándar procedural (A-03). 1 u = 1 m, Y arriba, frente en -Z,
// pivote en el suelo bajo el centro del kart. Reemplazable por un .glb con los mismos nodos.

export interface KartOptions {
  accent?: number;
}

export interface KartPose {
  steer: number; // -1..1
  wheelSpin: number; // radianes acumulados de rodado
}

const MAX_STEER = THREE.MathUtils.degToRad(30);
const MAX_WHEEL_STEER = Math.PI / 2;

interface Mats {
  rubber: THREE.Material;
  graphite: THREE.Material;
  steel: THREE.Material;
  light: THREE.Material;
  accent: THREE.Material;
  visor: THREE.Material;
}

function makeMats(accent: number): Mats {
  const m = (c: number) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  return {
    rubber: m(0x15161a),
    graphite: m(0x2b2e33),
    steel: m(0x8a8f98),
    light: m(0xc9cdd2),
    accent: m(accent),
    visor: m(0x0a0b0d),
  };
}

function box(
  w: number, h: number, d: number, mat: THREE.Material,
  x: number, y: number, z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  return mesh;
}

// Caño entre dos puntos.
function tube(
  a: [number, number, number], b: [number, number, number], r: number, mat: THREE.Material,
): THREE.Mesh {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dir.length(), 6), mat);
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

// Miembro de bloque (maniquí) entre dos puntos.
function limb(
  a: [number, number, number], b: [number, number, number], r: number, mat: THREE.Material,
): THREE.Mesh {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(r * 2, dir.length(), r * 2), mat);
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function makeWheel(name: string, radius: number, width: number, m: Mats): THREE.Group {
  const wheel = new THREE.Group();
  wheel.name = name;
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 14), m.rubber);
  tire.rotation.z = Math.PI / 2;
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.55, radius * 0.55, width + 0.02, 8), m.steel);
  hub.rotation.z = Math.PI / 2;
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width + 0.04, 6), m.graphite);
  cap.rotation.z = Math.PI / 2;
  wheel.add(tire, hub, cap);
  return wheel;
}

function makeNose(m: Mats): THREE.Group {
  const g = new THREE.Group();
  // Cuña: perfil en (z, y), extruido en ancho.
  const s = new THREE.Shape();
  s.moveTo(-0.92, 0.1);
  s.lineTo(-0.92, 0.17);
  s.lineTo(-0.28, 0.31);
  s.lineTo(-0.28, 0.1);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: false });
  geo.translate(0, 0, -0.25);
  geo.rotateY(-Math.PI / 2);
  g.add(new THREE.Mesh(geo, m.graphite));
  // Placa de número (sin texto), inclinada con la pendiente de la cuña.
  const plate = box(0.34, 0.02, 0.22, m.accent, 0, 0.255, -0.6);
  plate.rotation.x = -Math.atan2(0.14, 0.64);
  g.add(plate);
  return g;
}

export function createKartModel(opts: KartOptions = {}): THREE.Group {
  const m = makeMats(opts.accent ?? 0xff6a00);
  const kart = new THREE.Group();
  kart.name = 'kart';

  // --- kart_body ---
  const body = new THREE.Group();
  body.name = 'kart_body';
  const ty = 0.1;
  const r = 0.022;
  // Chasis de caños.
  body.add(tube([-0.3, ty, -0.7], [-0.3, ty, 0.75], r, m.steel));
  body.add(tube([0.3, ty, -0.7], [0.3, ty, 0.75], r, m.steel));
  body.add(tube([-0.3, ty, -0.65], [0.3, ty, -0.65], r, m.steel));
  body.add(tube([-0.3, ty, 0.0], [0.3, ty, 0.0], r, m.steel));
  body.add(tube([-0.3, ty, 0.7], [0.3, ty, 0.7], r, m.steel));
  // Ejes.
  body.add(tube([-0.58, 0.2, 0.625], [0.58, 0.2, 0.625], 0.025, m.steel));
  body.add(tube([-0.55, 0.17, -0.625], [-0.3, ty, -0.625], 0.02, m.steel));
  body.add(tube([0.55, 0.17, -0.625], [0.3, ty, -0.625], 0.02, m.steel));
  // Pontones laterales angulosos.
  for (const sx of [-1, 1]) {
    const pod = box(0.2, 0.14, 0.72, m.graphite, sx * 0.47, 0.19, 0.05);
    pod.rotation.z = sx * 0.12;
    body.add(pod);
    body.add(box(0.012, 0.09, 0.3, m.accent, sx * 0.575, 0.2, 0.05));
  }
  // Trompa en cuña con placa.
  body.add(makeNose(m));
  // Paragolpes delantero.
  body.add(tube([-0.4, 0.16, -1.0], [0.4, 0.16, -1.0], 0.02, m.steel));
  body.add(tube([-0.4, 0.28, -0.96], [0.4, 0.28, -0.96], 0.02, m.steel));
  for (const sx of [-1, 1]) {
    body.add(tube([sx * 0.4, 0.16, -1.0], [sx * 0.4, 0.28, -0.96], 0.02, m.steel));
    body.add(tube([sx * 0.4, 0.16, -1.0], [sx * 0.3, 0.14, -0.78], 0.02, m.steel));
    body.add(tube([sx * 0.4, 0.28, -0.96], [sx * 0.3, 0.28, -0.78], 0.02, m.steel));
    body.add(tube([sx * 0.3, 0.14, -0.78], [sx * 0.3, 0.28, -0.78], 0.02, m.steel));
  }
  // Paragolpes trasero.
  body.add(tube([-0.4, 0.2, 1.0], [0.4, 0.2, 1.0], 0.02, m.steel));
  for (const sx of [-1, 1]) {
    body.add(tube([sx * 0.4, 0.2, 1.0], [sx * 0.3, 0.14, 0.75], 0.02, m.steel));
  }
  // Asiento tipo cuenco.
  body.add(box(0.4, 0.04, 0.38, m.accent, 0, 0.19, 0.2));
  const back = box(0.4, 0.32, 0.05, m.accent, 0, 0.36, 0.42);
  back.rotation.x = 0.18;
  body.add(back);
  body.add(box(0.04, 0.16, 0.3, m.accent, -0.2, 0.26, 0.25));
  body.add(box(0.04, 0.16, 0.3, m.accent, 0.2, 0.26, 0.25));
  // Arco del respaldo.
  body.add(tube([-0.22, 0.12, 0.45], [-0.2, 0.5, 0.5], 0.016, m.steel));
  body.add(tube([0.22, 0.12, 0.45], [0.2, 0.5, 0.5], 0.016, m.steel));
  body.add(tube([-0.2, 0.5, 0.5], [0.2, 0.5, 0.5], 0.016, m.steel));
  // Columna de dirección (~72° sobre la horizontal).
  body.add(tube([0, 0.217, -0.328], [0, 0.55, -0.22], 0.02, m.steel));
  // Motor trasero y escape a la derecha.
  body.add(box(0.24, 0.2, 0.24, m.light, 0, 0.3, 0.7));
  body.add(box(0.2, 0.06, 0.2, m.graphite, 0, 0.43, 0.7));
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 8), m.graphite);
  cyl.rotation.z = Math.PI / 2;
  cyl.position.set(0.17, 0.3, 0.7);
  body.add(cyl);
  body.add(tube([0.2, 0.3, 0.7], [0.36, 0.3, 0.78], 0.025, m.steel));
  body.add(tube([0.36, 0.3, 0.78], [0.36, 0.3, 0.9], 0.025, m.steel));
  const muffler = tube([0.36, 0.3, 0.9], [0.36, 0.58, 0.9], 0.05, m.accent);
  body.add(muffler);
  kart.add(body);

  // --- Ruedas ---
  const fl = makeWheel('wheel_fl', 0.17, 0.14, m);
  const fr = makeWheel('wheel_fr', 0.17, 0.14, m);
  for (const [w, sx] of [[fl, -1], [fr, 1]] as const) {
    const pivot = new THREE.Group();
    pivot.name = `steer_${w.name.slice(-2)}`;
    pivot.position.set(sx * 0.55, 0.17, -0.625);
    pivot.add(w);
    kart.add(pivot);
  }
  const rl = makeWheel('wheel_rl', 0.2, 0.24, m);
  const rr = makeWheel('wheel_rr', 0.2, 0.24, m);
  rl.position.set(-0.58, 0.2, 0.625);
  rr.position.set(0.58, 0.2, 0.625);
  kart.add(rl, rr);

  // --- Volante ---
  const sw = new THREE.Group();
  sw.name = 'steering_wheel';
  sw.position.set(0, 0.55, -0.22);
  sw.rotation.x = -THREE.MathUtils.degToRad(72);
  sw.add(new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.018, 5, 12), m.graphite));
  sw.add(box(0.28, 0.025, 0.025, m.graphite, 0, 0, 0));
  kart.add(sw);

  // --- Corredor provisorio ---
  const anchor = new THREE.Group();
  anchor.name = 'rider_anchor';
  anchor.position.set(0, 0.28, 0.2);
  const torso = box(0.32, 0.42, 0.2, m.graphite, 0, 0.26, 0.03);
  torso.rotation.x = 0.15;
  anchor.add(torso);
  anchor.add(box(0.3, 0.14, 0.24, m.graphite, 0, 0.02, -0.02));
  anchor.add(box(0.1, 0.06, 0.1, m.graphite, 0, 0.5, 0.07)); // cuello
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), m.accent);
  helmet.position.set(0, 0.67, 0.06);
  anchor.add(helmet);
  anchor.add(box(0.2, 0.07, 0.1, m.visor, 0, 0.67, -0.07));
  for (const sx of [-1, 1]) {
    anchor.add(box(0.1, 0.06, 0.12, m.accent, sx * 0.19, 0.46, 0.03)); // hombro
    anchor.add(limb([sx * 0.19, 0.44, 0.03], [sx * 0.15, 0.3, -0.2], 0.04, m.graphite));
    anchor.add(box(0.08, 0.08, 0.08, m.rubber, sx * 0.13, 0.28, -0.4)); // mano
    anchor.add(limb([sx * 0.15, 0.3, -0.2], [sx * 0.13, 0.28, -0.4], 0.035, m.graphite));
    anchor.add(limb([sx * 0.1, 0, 0], [sx * 0.1, 0.04, -0.4], 0.055, m.graphite)); // muslo
    anchor.add(limb([sx * 0.1, 0.04, -0.4], [sx * 0.1, -0.1, -0.7], 0.045, m.graphite)); // pierna
    anchor.add(box(0.1, 0.07, 0.18, m.rubber, sx * 0.1, -0.11, -0.74)); // pie
  }
  kart.add(anchor);

  setKartPose(kart, { steer: 0, wheelSpin: 0 });
  return kart;
}

export function setKartPose(kart: THREE.Object3D, pose: KartPose): void {
  const steer = THREE.MathUtils.clamp(pose.steer, -1, 1);
  for (const side of ['fl', 'fr']) {
    const pivot = kart.getObjectByName(`steer_${side}`);
    if (pivot) pivot.rotation.y = -steer * MAX_STEER;
  }
  for (const name of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
    const w = kart.getObjectByName(name);
    if (w) w.rotation.x = -pose.wheelSpin; // frente -Z: rodar hacia adelante
  }
  const sw = kart.getObjectByName('steering_wheel');
  if (sw) sw.rotation.z = -steer * MAX_WHEEL_STEER;
}

export function countTriangles(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry;
    n += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(n);
}
