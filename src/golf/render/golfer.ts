// El jugador de golf (G-02): public/models/golf/<id>.glb, hecho con tools/golfista.py. Todo se calcula, no hay animaciones grabadas:
// el Golpe es un arco con posiciones clave, las dos manos van siempre donde está el palo y los pies quedan clavados en el piso.
// Diestro: parado a la izquierda de la pelota. Espacio local: frente en +x, la bandera hacia -z, origen entre los pies.
import * as THREE from 'three';
import { loadModel } from '../../render/models';
import { CLUBS, PUTTER } from '../sim/clubs';
import { clubGeometry } from './club-models';
import type { ClubKind } from './club-models';

export type Mood = 'great' | 'good' | 'bad';
export interface GolferFrame {
  phase: 'intro' | 'aim' | 'swing' | 'flight' | 'settle' | 'holed';
  clock: number; // s desde que empezó la fase
  s: number; // 0 = palo en la pelota, 1 = arriba atrás, -1 = final del Golpe
  club: number;
  heading: number;
  at: { x: number; y: number; z: number }; // desde dónde pega (en el piso)
  ball: { x: number; y: number; z: number };
  pin: { x: number; y: number; z: number };
  camera: { x: number; y: number; z: number };
  mood: Mood;
  sorry: boolean; // la anterior se perdió: arranca el Golpe con bronca
  ground: (x: number, z: number) => number;
}

const DEG = Math.PI / 180;
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const smooth = (a: number, b: number, v: number): number => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
const wave = (t: number, from: number, to: number): number => smooth(from, from + 0.3, t) * (1 - smooth(to - 0.3, to, t)); // sube, se queda y baja
const vec = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

// Cómo se para con cada palo: manos (x, y), pelota adelante (reach) y hacia la bandera (off), medio ancho de pies, inclinación.
interface Stance { hands: [number, number]; reach: number; off: number; feet: number; tilt: number; hip: [number, number] }
const STANCE: Record<ClubKind, Stance> = {
  wood: { hands: [0.36, 0.74], reach: 0.9, off: 0.12, feet: 0.23, tilt: 33, hip: [-0.075, 0.75] },
  iron: { hands: [0.33, 0.7], reach: 0.76, off: 0.05, feet: 0.19, tilt: 37, hip: [-0.085, 0.75] },
  putter: { hands: [0.27, 0.72], reach: 0.5, off: 0.04, feet: 0.14, tilt: 40, hip: [-0.1, 0.76] },
};
const kindOf = (club: number): ClubKind => (club === PUTTER ? 'putter' : /^\dW$/.test(CLUBS[club].id) ? 'wood' : 'iron');

// Posiciones clave del Golpe. Ángulos en grados dentro del plano del Golpe: + hacia atrás, - hacia la bandera.
//  t, manos, palo, radio, k (cuánto queda de la postura inicial), fuera del plano (m), palo fuera del plano, pecho, cadera, peso (m), erguido, talón, giro sobre sí mismo
const BACK = [
  [0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
  [0.3, 32, 42, 1, 0.85, 0, 0, 26, 8, 0.015, 0, 0, 12],
  [0.62, 86, 146, 0.99, 0.35, 0.04, 0, 62, 25, 0.03, 0, 0, 62],
  [1, 142, 246, 0.95, 0, 0.07, -4, 88, 42, 0.035, 0.03, 0, 88],
];
const DOWN = [
  [0, -4, 3, 1, 1, 0, 0, -10, -36, -0.07, 0.05, 0.15, 0],
  [0.12, 14, 62, 1, 0.9, 0, 0, 10, -26, -0.065, 0.03, 0.1, 16],
  [0.35, 52, 156, 0.99, 0.5, 0.03, 0, 36, -6, -0.05, 0, 0, 48],
  [0.65, 100, 218, 0.97, 0.15, 0.05, 0, 66, 18, -0.02, 0, 0, 75],
  [1, 142, 246, 0.95, 0, 0.07, -4, 88, 42, 0.035, 0.03, 0, 88],
];
const FOLLOW = [
  [0, -4, 3, 1, 1, 0, 0, -10, -36, -0.07, 0.05, 0.15, 0],
  [0.2, -36, -42, 1, 0.8, 0.01, 0, -34, -52, -0.085, 0.1, 0.35, -28],
  [0.45, -84, -104, 0.98, 0.3, 0.05, 0, -66, -68, -0.1, 0.3, 0.6, -66],
  [0.75, -136, -190, 0.88, 0, 0.06, -14, -90, -78, -0.11, 0.6, 0.85, -85],
  [1, -156, -252, 0.8, 0, 0.05, -26, -102, -84, -0.115, 0.8, 1, -88],
];
const PUTT = [-1, 0, 1].map((k) => [k, 24 * k, 24 * k, 1, 1, 0, 0, 9 * k, 0, 0, 0, 0, 0]);
const WIDTH = BACK[0].length - 1;
function curve(rows: number[][], t: number, out: number[]): number[] {
  const n = rows.length - 1;
  const u = clamp(t, rows[0][0], rows[n][0]);
  let i = 0;
  while (i < n - 1 && u > rows[i + 1][0]) i++;
  const [p, a, b, q] = [rows[Math.max(0, i - 1)], rows[i], rows[i + 1], rows[Math.min(n, i + 2)]];
  const h = b[0] - a[0];
  const k = (u - a[0]) / h;
  for (let c = 1; c <= WIDTH; c++) {
    const m0 = i > 0 ? ((b[c] - p[c]) / (b[0] - p[0])) * h : b[c] - a[c];
    const m1 = i < n - 1 ? ((q[c] - a[c]) / (q[0] - a[0])) * h : b[c] - a[c];
    out[c - 1] = a[c] + k * (m0 + k * (3 * (b[c] - a[c]) - 2 * m0 - m1 + k * (m0 + m1 - 2 * (b[c] - a[c]))));
  }
  return out;
}

// Lo que se suma al Golpe: gestos y descanso. Cada canal persigue su objetivo con arranque y frenada suaves, así todo se puede cortar.
const EXTRAS = { stand: 0, free: 0, fx: 0, fy: 0.9, fz: -0.2, chest: 0, hips: 0, shift: 0, tilt: 0, dip: 0, lift: 0, waggle: 0, yaw: 0, pitch: -40, roll: 0 };
type Extra = keyof typeof EXTRAS;
const KEYS = Object.keys(EXTRAS) as Extra[];

interface Limb { side: 1 | -1; a: THREE.Object3D; b: THREE.Object3D; end: THREE.Object3D; l1: number; l2: number; d1: THREE.Vector3; d2: THREE.Vector3 }
interface Foot { x: number; z: number; turn: number; from: [number, number, number]; to: [number, number, number]; t: number }

const TOE = vec(0.142, -0.07, 0);
const ANKLE = 0.1;
const APART = 0.04; // m de cada mano al centro del puño del palo

function build(model: THREE.Group, root: THREE.Group) {
  const material = new THREE.MeshLambertMaterial();
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    material.map ??= (m.material as THREE.MeshStandardMaterial).map;
    m.material = material;
    m.castShadow = true;
    m.frustumCulled = false;
  });
  // Algo de luz propia: a contraluz se le tiene que ver la cara.
  material.emissiveMap = material.map;
  material.emissive.setScalar(0.34);
  root.add(model);
  const node = (n: string): THREE.Object3D => {
    const o = model.getObjectByName(n);
    if (!o) throw new Error(`Al golfista le falta ${n}`);
    return o;
  };
  const limb = (side: 1 | -1, a: string, b: string, end: string): Limb => {
    const [p, q, r] = [node(a), node(b), node(end)];
    return { side, a: p, b: q, end: r, l1: q.position.length(), l2: r.position.length(), d1: q.position.clone().normalize(), d2: r.position.clone().normalize() };
  };
  const [hips, spine, chest, head] = ['hips', 'spine', 'chest', 'head'].map(node);
  const neck = head.position.clone();
  const arms = [limb(1, 'armL', 'foreL', 'handL'), limb(-1, 'armR', 'foreR', 'handR')];
  const legs = [limb(1, 'legL', 'shinL', 'footL'), limb(-1, 'legR', 'shinR', 'footR')];
  // Agarre: dónde queda el palo dentro de cada puño y la rotación que lo lleva a la base del palo.
  const grips = ['gripL', 'gripR'].map((n) => {
    const g = node(n);
    const [q, c] = [vec().fromArray(g.userData.q as number[]), vec().fromArray(g.userData.c as number[])];
    const undo = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(q, c, vec().crossVectors(q, c))).invert();
    return { offset: g.position.clone(), undo };
  });

  // Un palo por tipo; se muestra el que está en la mano.
  const metal = new THREE.MeshLambertMaterial({ vertexColors: true });
  const setups = {} as Record<ClubKind, { stance: Stance; mesh: THREE.Mesh; length: number; pivot: THREE.Vector3; D: THREE.Vector3; T: THREE.Vector3; N: THREE.Vector3; r: number; e: number; g: number }>;
  for (const kind of ['wood', 'iron', 'putter'] as const) {
    const st = STANCE[kind];
    const pivot = vec(0.2, 1.1, 0);
    const spot = vec(st.reach - 0.04, 0, -st.off + 0.045); // donde apoya la cabeza, detrás de la pelota
    const D = spot.clone().sub(pivot).normalize();
    const T = vec(0, 0, 1).addScaledVector(D, -D.z).normalize();
    const N = vec().crossVectors(T, D);
    const hands = vec(st.hands[0], st.hands[1], -st.off * 0.5).sub(pivot);
    const [r, e] = [hands.dot(D), hands.dot(N)];
    hands.copy(pivot).addScaledVector(D, r).addScaledVector(N, e);
    const shaft = spot.clone().sub(hands);
    const length = shaft.length();
    const mesh = new THREE.Mesh(clubGeometry(kind, length, Math.asin(-shaft.y / length)), metal);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.visible = false;
    root.add(mesh);
    setups[kind] = { stance: st, mesh, length, pivot, D, T, N, r, e, g: Math.asin(shaft.dot(N) / length) };
  }

  const now: Record<Extra, number> = { ...EXTRAS };
  const mid: Record<Extra, number> = { ...EXTRAS };
  const want: Record<Extra, number> = { ...EXTRAS };
  const [pose, other]: number[][] = [new Array(WIDTH).fill(0), new Array(WIDTH).fill(0)];
  const feet: Foot[] = [0, 1].map(() => ({ x: 1e6, z: 0, turn: 0, from: [0, 0, 0], to: [0, 0, 0], t: 1 }));
  let kind: ClubKind = 'wood';
  let held = -1; // palo elegido
  let swap = 1; // 0..1, cambio de palo
  let peak = 0; // hasta dónde subió este Golpe
  let falling = false; // ya viene bajando
  let last = 0;
  let quiet = 0; // s sin tocar nada
  let lastHeading = 0;
  let turnSpeed = 0;

  // Rotaciones y puntos, en el espacio del jugador
  const [qHips, qSpine, qChest, qHead, qHand, qA, qB, q0, q1] = Array.from({ length: 9 }, () => new THREE.Quaternion());
  const [pHips, pChest, G, c, q, n, S, W, E, to, bend, dir, v0, v1, v2] = Array.from({ length: 15 }, () => vec());
  const m4 = new THREE.Matrix4();
  const [X, Y, Z] = [vec(1, 0, 0), vec(0, 1, 0), vec(0, 0, 1)];
  const tilted = (out: THREE.Quaternion, tilt: number, turn: number, side: number): THREE.Quaternion =>
    out.setFromAxisAngle(Z, -tilt * DEG).multiply(q0.setFromAxisAngle(Y, -turn * DEG)).multiply(q0.setFromAxisAngle(X, side * DEG));
  const basis = (out: THREE.Quaternion, d: THREE.Vector3, ref: THREE.Vector3): THREE.Quaternion => {
    v0.copy(ref).addScaledVector(d, -ref.dot(d)).normalize();
    return out.setFromRotationMatrix(m4.makeBasis(d, v0, v1.crossVectors(d, v0)));
  };
  // Codo o rodilla: del punto S al W con dos huesos, doblando hacia `pole`. Deja la articulación en E.
  const hinge = (l: Limb, pole: THREE.Vector3): void => {
    to.copy(W).sub(S);
    const d = clamp(to.length(), Math.abs(l.l1 - l.l2) + 0.02, (l.l1 + l.l2) * 0.998);
    to.normalize();
    const along = (l.l1 * l.l1 - l.l2 * l.l2 + d * d) / (2 * d);
    bend.copy(pole).addScaledVector(to, -pole.dot(to)).normalize();
    E.copy(S).addScaledVector(to, along).addScaledVector(bend, Math.sqrt(Math.max(0, l.l1 * l.l1 - along * along)));
    W.copy(S).addScaledVector(to, d);
  };

  // Postura de referencia de cada brazo (la de pararse a pegar): ahí no hay nada torcido.
  const refs: { upper: THREE.Quaternion; lower: THREE.Quaternion; turn?: number }[] = [];
  function relaxedArm(l: Limb, upper: THREE.Vector3, lower: THREE.Vector3): (typeof refs)[number] {
    const back = qChest.clone().invert();
    const a = qChest.clone().multiply(new THREE.Quaternion().setFromUnitVectors(l.d1, upper.clone().applyQuaternion(back)));
    const b = a.clone().multiply(new THREE.Quaternion().setFromUnitVectors(l.d2, lower.clone().applyQuaternion(a.clone().invert())));
    return { upper: basis(new THREE.Quaternion(), upper, bend).invert().multiply(a), lower: basis(new THREE.Quaternion(), lower, bend).invert().multiply(b) };
  }

  function targets(f: GolferFrame): void {
    Object.assign(want, EXTRAS);
    const t = f.clock;
    // Mirada: hacia un punto del mundo, como giro y altura respecto de su frente.
    const look = (p: { x: number; y: number; z: number }, k = 1): void => {
      const [dx, dz] = [p.x - root.position.x, p.z - root.position.z];
      const [cos, sin] = [Math.cos(f.heading), Math.sin(f.heading)];
      const [lx, lz] = [dx * cos + dz * sin - 0.12, -dx * sin + dz * cos];
      const yaw = Math.atan2(lz, lx) / DEG;
      const pitch = Math.atan2(p.y - root.position.y - 1.5, Math.hypot(lx, lz)) / DEG;
      want.yaw = mix(want.yaw, clamp(yaw, -130, 130), k);
      want.pitch = mix(want.pitch, clamp(pitch, -46, 30), k);
    };
    // Mano izquierda suelta, en un punto respecto de su pecho (x adelante, z hacia su derecha).
    const free = (x: number, y: number, z: number): void => {
      const [k, j] = [Math.cos(want.chest * DEG), Math.sin(want.chest * DEG)];
      want.free = 1;
      [want.fx, want.fy, want.fz] = [x * k - z * j, y, x * j + z * k];
    };
    const relaxed = (): void => {
      want.stand = 1;
      want.shift = 0.03;
      free(-0.03, 0.905, -0.215); // mano en la cintura
    };
    look(f.ball);
    if (f.phase === 'intro') {
      relaxed();
      look(f.pin);
      want.pitch = Math.max(want.pitch, -4);
      [want.chest, want.hips] = [-26, -12];
    } else if (f.phase === 'aim') {
      if (f.sorry && t < 1.7) {
        relaxed();
        shame(t, free);
      } else if (t < (f.sorry ? 2 : 0.35)) {
        relaxed();
        look(f.pin);
      } else rest(quiet, look, free, relaxed, f);
    } else if (f.phase === 'flight' || f.phase === 'settle') {
      // Aguanta el final del Golpe, y después baja el palo y se queda mirando.
      if (f.club === PUTTER) {
        if (t > 0.5) look(f.ball);
      } else if (t > 1.5) {
        relaxed();
        look(f.ball);
        [want.chest, want.hips] = [-46, -26];
      }
    } else if (f.phase === 'holed') {
      relaxed();
      [want.chest, want.hips] = [-74, -56];
      look(f.camera, t > 0.9 ? 1 : 0);
      if (f.mood === 'bad') shame(t - 0.5, free);
      else celebrate(t - 0.45, f.mood === 'great', free);
    }
  }
  // Puño que baja dos veces, cortito. En los muy buenos, arriba de la cabeza.
  function celebrate(t: number, great: boolean, free: (x: number, y: number, z: number) => void): void {
    if (t < 0) return;
    const pump = t < 1.5 ? 0.5 - 0.5 * Math.cos(clamp(t, 0, 1.4) * Math.PI * 2 * (2 / 1.4)) : 0;
    if (t < 1.75) {
      if (great) free(0.14, 1.66 - 0.18 * pump, -0.36);
      else free(0.3, 1.27 - 0.15 * pump, -0.24);
      want.dip = 0.03 * pump + (great ? 0.01 : 0);
      want.tilt = -3 + 6 * pump;
      if (great) want.lift = 0.05 * (1 - pump);
    }
    want.pitch += t > 1.7 && t < 2.2 ? -10 : 3; // asiente
    want.roll = 4;
  }
  // Bronca tranquila: mano a la gorra, la cabeza baja y dice que no.
  function shame(t: number, free: (x: number, y: number, z: number) => void): void {
    if (t < 0) return;
    const k = wave(t, 0, 1.9);
    [want.pitch, want.yaw] = [mix(want.pitch, -34, k), mix(want.yaw, want.chest + 9 * Math.sin(t * 7.5) * wave(t, 0.35, 1.7), k)];
    want.tilt = 9 * k;
    if (t < 1.5) free(0.16, 1.46, -0.15);
  }
  // Esperando: respira y, cada tanto, una sola cosa chica.
  function rest(t: number, look: (p: { x: number; y: number; z: number }, k?: number) => void, free: (x: number, y: number, z: number) => void, relaxed: () => void, f: GolferFrame): void {
    const turn = Math.floor(t / 7);
    const u = t % 7;
    want.shift = 0.012 * Math.sin(t * 0.9);
    if (f.club === PUTTER) {
      if (u > 2.4 && u < 4.4) look(f.pin);
      return;
    }
    if (turn % 4 === 3) {
      // Descansa: se endereza, mira para acá y vuelve.
      if (u > 0.8 && u < 5.2) {
        relaxed();
        [want.chest, want.hips] = [-14, -6];
        look(u < 3.1 ? f.camera : f.pin);
        want.pitch = Math.max(want.pitch, -4);
      }
    } else if (turn % 4 === 1) {
      if (u > 1.6 && u < 3.4) {
        // Se acomoda la gorra
        free(0.2, 1.4 + 0.012 * Math.sin(u * 13), -0.16);
        want.pitch += 12;
        want.tilt = -5;
      }
    } else {
      if (u > 1.4 && u < 3.3) look(f.pin); // mide con la mirada
      if (u > 3.9 && u < 5.4) {
        want.waggle = 15 * Math.sin((u - 3.9) * Math.PI * 2 * (2 / 1.5));
        want.lift = 0.025;
      }
    }
  }

  function step(dt: number, f: GolferFrame, st: Stance): void {
    const [cos, sin] = [Math.cos(f.heading), Math.sin(f.heading)];
    feet.forEach((foot, i) => {
      const side = i === 0 ? -1 : 1; // izquierda, hacia la bandera
      const turn = f.heading + (i === 0 ? -0.24 : 0.07);
      const lz = side * mix(st.feet, 0.15, now.stand * (f.phase === 'aim' ? 0 : 1));
      const [x, z] = [root.position.x - lz * sin, root.position.z + lz * cos];
      const far = Math.hypot(x - foot.x, z - foot.z);
      if (far > 1.2) Object.assign(foot, { x, z, turn, t: 1 });
      const twist = Math.atan2(Math.sin(turn - foot.turn), Math.cos(turn - foot.turn));
      if (foot.t >= 1 && feet[1 - i].t >= 0.75 && (far > 0.045 || Math.abs(twist) > 0.14)) Object.assign(foot, { t: 0, from: [foot.x, foot.z, foot.turn] });
      if (foot.t < 1) {
        foot.t = Math.min(1, foot.t + dt / 0.24);
        const k = smooth(0, 1, foot.t);
        foot.x = mix(foot.from[0], x, k);
        foot.z = mix(foot.from[1], z, k);
        foot.turn = foot.from[2] + Math.atan2(Math.sin(turn - foot.from[2]), Math.cos(turn - foot.from[2])) * k;
      }
    });
  }

  function update(dt: number, time: number, f: GolferFrame): void {
    // Palo nuevo: lo levanta, cambia y lo vuelve a apoyar.
    if (held !== f.club) {
      const next = kindOf(f.club);
      if (held < 0) kind = next;
      else swap = next === kind ? 0.45 : 0;
      held = f.club;
      quiet = 0;
    }
    if (swap < 1) {
      swap = Math.min(1, swap + dt / 0.42);
      if (swap >= 0.4) kind = kindOf(held);
    }
    const setup = setups[kind];
    for (const k of ['wood', 'iron', 'putter'] as const) setups[k].mesh.visible = k === kind;
    const st = setup.stance;

    turnSpeed = Math.abs(f.heading - lastHeading) / Math.max(dt, 1e-3);
    lastHeading = f.heading;
    quiet = f.phase === 'aim' && turnSpeed < 0.004 ? quiet + dt : 0;
    const [cos, sin] = [Math.cos(f.heading), Math.sin(f.heading)];
    // Parado de modo que la cabeza del palo quede justo detrás de la pelota.
    const [ox, oz] = [st.reach, -st.off];
    root.position.set(f.at.x - (ox * cos - oz * sin), f.at.y, f.at.z - (ox * sin + oz * cos));
    root.rotation.y = -f.heading;

    targets(f);
    const rate = 1 - Math.exp(-(f.phase === 'swing' ? 26 : 12) * dt);
    const slow = 1 - Math.exp(-(f.phase === 'swing' ? 26 : 7.5) * dt);
    for (const k of KEYS) {
      const a = k === 'stand' || k === 'free' || k === 'chest' || k === 'hips' ? slow : rate;
      mid[k] += (want[k] - mid[k]) * a;
      now[k] += (mid[k] - now[k]) * a;
    }

    // El Golpe: subida, bajada (la cadera va primero y el palo se queda atrás) y final.
    const s = f.s;
    if (kind === 'putter') curve(PUTT, s, pose);
    else if (s >= 0) {
      if (f.phase !== 'swing') [peak, falling] = [0, false];
      falling ||= s < last - 1e-4 && peak > 0.1;
      if (!falling) peak = Math.max(peak, s);
      curve(BACK, s, pose);
      const k = falling ? smooth(0, 0.3, (peak - s) / peak) : 0;
      if (k > 0) {
        curve(DOWN, s, other);
        for (let i = 0; i < WIDTH; i++) pose[i] = mix(pose[i], other[i], k);
      }
    } else curve(FOLLOW, -s, pose);
    last = s;
    const [hand, shaft, radius, keep, off, open, chestTurn, hipTurn, shift, up, heel, roll] = pose;

    // Cuerpo
    const w = now.stand;
    const calm = 1 - clamp(Math.abs(s) * 5, 0, 1);
    const breath = Math.sin(time * 1.75) * calm;
    const tall = Math.max(up, w);
    const tilt = mix(st.tilt, 3, tall) + now.tilt;
    const k0 = 1 - w;
    tilted(qHips, tilt * 0.55, hipTurn * k0 + now.hips, 0);
    tilted(qChest, tilt - breath * 0.7, chestTurn * k0 + now.chest + Math.sin(time * 0.8) * 0.8 * calm, -shift * 60 * k0 + now.shift * 40);
    qSpine.slerpQuaternions(qHips, qChest, 0.5);
    pHips.set(mix(st.hip[0], 0, tall), mix(st.hip[1], 0.79, tall) - now.dip + breath * 0.0025, shift * k0 + now.shift);

    // Pies: apoyados donde están; el de atrás levanta el talón al terminar el Golpe.
    step(dt, f, st);
    const ankles = feet.map((foot, i) => {
      const [dx, dz] = [foot.x - root.position.x, foot.z - root.position.z];
      const p = vec(dx * cos + dz * sin, f.ground(foot.x, foot.z) - root.position.y + Math.sin(Math.PI * foot.t) * 0.05, -dx * sin + dz * cos);
      const roll = i === 1 ? heel * k0 : 0;
      const rot = new THREE.Quaternion().setFromAxisAngle(Y, -(foot.turn - f.heading) + roll * 0.75).multiply(q0.setFromAxisAngle(Z, -roll * 0.95));
      // Gira sobre la punta
      const flat = v2.copy(TOE).applyAxisAngle(Y, -(foot.turn - f.heading)).add(p).add(v0.set(0, ANKLE, 0));
      p.copy(flat).sub(v0.copy(TOE).applyQuaternion(rot));
      return { p, rot };
    });
    pHips.y += clamp((ankles[0].p.y + ankles[1].p.y) / 2 - ANKLE - 0.02 * heel, -0.2, 0.2) * 0.7;
    legs.forEach((l, i) => {
      S.copy(l.a.position).applyQuaternion(qHips).add(pHips);
      const over = S.distanceTo(ankles[i].p) - (l.l1 + l.l2) * 0.992;
      if (over > 0) pHips.y -= over * 1.05;
    });
    hips.position.copy(pHips);
    hips.quaternion.copy(qHips);
    spine.quaternion.copy(q0.copy(qHips).invert()).multiply(qSpine);
    chest.quaternion.copy(q0.copy(qSpine).invert()).multiply(qChest);
    pChest.copy(pHips).add(v0.copy(spine.position).applyQuaternion(qHips)).add(v0.copy(chest.position).applyQuaternion(qSpine));
    legs.forEach((l, i) => {
      const { p, rot } = ankles[i];
      S.copy(l.a.position).applyQuaternion(qHips).add(pHips);
      W.copy(p);
      dir.set(1, 0, 0).applyQuaternion(rot).add(v2.set(1, 0, 0).applyQuaternion(qHips)).add(v2.set(0.25, 0, -l.side * 0.35));
      dir.y = 0;
      hinge(l, dir.normalize());
      dir.copy(bend);
      const [thigh, shin] = [qA, qB];
      basis(thigh, v2.copy(E).sub(S).normalize(), dir).multiply(basis(q1, l.d1, X).invert());
      basis(shin, v2.copy(W).sub(E).normalize(), dir).multiply(basis(q1, l.d2, X).invert());
      l.a.quaternion.copy(q0.copy(qHips).invert()).multiply(thigh);
      l.b.quaternion.copy(q0.copy(thigh).invert()).multiply(shin);
      l.end.quaternion.copy(q0.copy(shin).invert()).multiply(rot);
    });

    // Palo: en el arco del Golpe o apoyado al costado
    const { pivot, D, T, N, length } = setup;
    const frame = (out: THREE.Quaternion): THREE.Quaternion => {
      q.addScaledVector(c, -q.dot(c)).normalize();
      return out.setFromRotationMatrix(m4.makeBasis(q, c, n.crossVectors(q, c)));
    };
    const aim = (out: THREE.Vector3, deg: number): THREE.Vector3 => out.copy(D).multiplyScalar(Math.cos(deg * DEG)).addScaledVector(T, Math.sin(deg * DEG));
    const tip = shaft + now.waggle;
    const side = setup.g * keep + open * DEG;
    G.copy(aim(v2, hand + now.waggle * 0.12)).multiplyScalar(setup.r * radius).addScaledVector(N, setup.e * keep + off).add(pivot);
    c.copy(aim(v2, tip)).multiplyScalar(Math.cos(side)).addScaledVector(N, Math.sin(side));
    const carry = Math.sin(Math.PI * swap) * 0.13 + now.lift;
    G.y += carry + breath * 0.004 * k0;
    // Cómo está girado sobre sí mismo: en la pelota la cara mira a la bandera; arriba y al final, acompaña a las muñecas.
    q.copy(aim(v2, tip + 90)).multiplyScalar(-Math.sin(roll * DEG)).addScaledVector(N, -Math.cos(roll * DEG));
    frame(qHand);
    if (w > 0.001) {
      // Descanso: el brazo derecho cuelga y la cabeza del palo apoya adelante
      G.lerp(v2.set(0.11, length * 0.86 + 0.02 + now.lift, 0.31), w);
      c.set(0.5, -0.86, 0.05).normalize();
      q.set(-0.86, -0.5, 0);
      qHand.slerp(frame(qB), w);
      c.set(0, 1, 0).applyQuaternion(qHand);
    }
    const shoulder = (l: Limb): THREE.Vector3 => S.copy(l.a.position).applyQuaternion(qChest).add(pChest);
    const wrist = (l: Limb, i: number): THREE.Vector3 => {
      qA.copy(qHand).multiply(grips[i].undo);
      return W.copy(grips[i].offset).applyQuaternion(qA).negate().add(G).addScaledVector(c, -l.side * APART);
    };
    const low = root.position.y; // el palo no se entierra
    for (let i = 0; i < 4; i++) {
      arms.forEach((l, j) => {
        if (j === 0 && now.free > 0.5) return;
        shoulder(l);
        wrist(l, j);
        const over = W.distanceTo(S) - (l.l1 + l.l2) * 0.985;
        if (over > 0) G.addScaledVector(v2.copy(W).sub(S).normalize(), -over);
      });
    }
    const [hx, hz] = [G.x + c.x * length, G.z + c.z * length];
    const floor = f.ground(root.position.x + hx * cos - hz * sin, root.position.z + hx * sin + hz * cos) - low;
    const buried = floor + 0.004 - (G.y + c.y * length);
    if (buried > 0) G.y += Math.min(buried, 0.12);
    setup.mesh.position.copy(G);
    setup.mesh.quaternion.copy(qHand);

    // Brazos
    arms.forEach((l, i) => {
      shoulder(l);
      wrist(l, i);
      const loose = i === 0 ? smooth(0, 1, now.free) : 0;
      if (loose > 0) {
        W.lerp(v2.set(now.fx, now.fy, now.fz).add(v0.set(pHips.x, pHips.y - 0.79, pHips.z)), loose);
        const near = 0.25 - W.distanceTo(S); // no pasa pegada al hombro
        if (near > 0) W.addScaledVector(v2.set(0.7, 0, -0.7).applyQuaternion(qChest), near);
      }
      dir.set(-0.35, -1, -l.side * 0.5);
      if (i === 1 && s < 0 && kind !== 'putter') dir.lerp(v2.set(0.9, -0.5, -0.5), smooth(0, 0.8, -s) * k0); // al final el derecho cruza por delante del pecho
      if (loose > 0) dir.lerp(v2.set(-0.45, -0.1, -1), loose);
      hinge(l, dir.applyQuaternion(qChest));
      const [upper, lower] = [v2.copy(E).sub(S).normalize(), dir.copy(W).sub(E).normalize()];
      refs[i] ??= relaxedArm(l, upper, lower);
      const ref = refs[i];
      // El codo manda cómo gira el brazo: así no pega vueltas aunque se doble del todo.
      basis(qB, upper, bend).multiply(q1.copy(ref.upper));
      l.a.quaternion.copy(q0.copy(qChest).invert()).multiply(qB);
      basis(qSpine, lower, bend).multiply(q1.copy(ref.lower));
      l.b.quaternion.copy(q0.copy(qB).invert()).multiply(qSpine);
      q1.copy(qSpine).invert().multiply(qA); // mano respecto del antebrazo
      // La mitad del giro de la muñeca la hace el antebrazo
      const turn = 2 * Math.atan2(q1.x * l.d2.x + q1.y * l.d2.y + q1.z * l.d2.z, q1.w);
      ref.turn ??= turn;
      const wrap = ref.turn + Math.atan2(Math.sin(turn - ref.turn), Math.cos(turn - ref.turn));
if (loose > 0) q1.slerp(q0.identity(), loose);
      l.b.quaternion.multiply(q0.setFromAxisAngle(l.d2, (wrap / 2) * (1 - loose)));
      l.end.quaternion.copy(q0.invert()).multiply(q1);
    });

    // Cabeza: mira a su objetivo, hasta donde le da el cuello
    const facing = chestTurn * k0 + now.chest;
    const eyes = clamp(now.yaw, facing - 78, facing + 78);
    const strain = s > 0.4 ? (s - 0.4) * 14 : 0;
    qHead.setFromAxisAngle(Y, -(eyes + strain) * DEG).multiply(q0.setFromAxisAngle(Z, (now.pitch - breath * 0.6) * DEG)).multiply(q0.setFromAxisAngle(X, now.roll * DEG));
    head.quaternion.copy(q0.copy(qChest).invert()).multiply(qHead);
    // La cabeza va un poco adelante del cuello: gira sobre su centro, para que el cuello no asome por atrás.
    head.position.copy(neck).add(v0.set(0.045, 0, 0)).sub(v2.set(0.045, 0, 0).applyQuaternion(head.quaternion));
  }
  // Una pasada quieta, para tomar la postura de referencia.
  const zero = { x: 0, y: 0, z: 0 };
  update(1 / 60, 0, { phase: 'swing', clock: 1, s: 0, club: 6, heading: 0, at: zero, ball: zero, pin: zero, camera: zero, mood: 'good', sorry: false, ground: () => 0 });
  held = -1;
  Object.assign(now, EXTRAS, { stand: 1 });
  Object.assign(mid, now);
  for (const foot of feet) foot.x = 1e6;
  return { update };
}

export function createGolfer(scene: THREE.Scene, id: string) {
  const root = new THREE.Group();
  scene.add(root);
  let rig: ReturnType<typeof build> | null = null;
  // Si no baja, se juega igual, sin nadie parado.
  const ready = loadModel(`golf/${id}.glb`).then((m) => void (rig = build(m, root))).catch((e) => console.warn('Golfista', e));
  return {
    root,
    ready,
    update: (dt: number, time: number, f: GolferFrame): void => rig?.update(dt, time, f),
  };
}
export type Golfer = ReturnType<typeof createGolfer>;
