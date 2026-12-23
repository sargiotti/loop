import * as THREE from 'three';
import { quality } from './quality';
import type { KartFrame } from './scene';

// Golpes (Q-02): destello de cómic con chispas donde pega el kart, más grande cuanto más fuerte, y estrellas que giran sobre
// la cabeza en un Trompo. Sale solo de los KartFrame, así que un Invitado ve lo mismo. Todo en pools, sin crear nada en carrera.
export const hitConfig = {
  min: 3.5, // m/s de golpe desde los que hay destello: un roce no
  full: 16, // m/s: tamaño máximo
  size: [0.5, 1.15] as [number, number], // m de radio, del golpe más chico al más grande
  time: 0.26, // s que dura el destello
  rest: 0.3, // s hasta el próximo del mismo kart (apoyado en un muro no titila)
  reach: 70, // m de la cámara: más lejos no se ve
  dizzy: 0.7, // s que siguen las estrellas al terminar el Trompo
};

const FLASHES = 8;
const SHARDS = Math.round(120 * quality.particleScale);
const SHARD_LIFE = 0.45; // s
const STARS = 5; // por kart
const MAX_KARTS = 8;
const STAR_Y = 1.38; // m sobre el piso del kart
const STAR_R = 0.45; // m de la ronda
const STAR_RATE = 7; // rad/s
const TOWARD = 0.7; // m hacia la cámara, para que el kart no tape el destello
const THEMES: Record<string, [number, number, number]> = {
  // borde, medio, centro
  'nave-quemada': [0x24100a, 0xff7a14, 0xfff0b8],
  'kuro-city': [0x120a2c, 0xff2f8e, 0xdffbff],
  'bahia-coral': [0x0b2c44, 0x18c9d6, 0xfffbe0],
};

// Estrella plana de `n` puntas en XY; `jag` hace desparejas las puntas (0: todas iguales).
function starGeometry(n: number, inner: number, jag: number, z: number): THREE.BufferGeometry {
  const pos = [0, 0, z];
  const idx: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? inner : 1 - jag * Math.abs(Math.sin(i * 12.9898) * 7.13 % 1);
    pos.push(Math.cos(a) * r, Math.sin(a) * r, z);
    idx.push(0, i + 1, ((i + 1) % (n * 2)) + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

interface Track {
  impact: number;
  airborne: boolean;
  spinning: boolean;
  vx: number;
  vz: number;
  wait: number; // s hasta que puede volver a dar un destello
  due: number; // s hasta soltar el destello pendiente (NaN: ninguno)
  power: number;
  fromX: number; // velocidad antes del golpe
  fromZ: number;
  stars: number; // 0..1
  dizzy: number; // s
}

export function createHitFx(scene: THREE.Scene) {
  const flat = (): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ fog: false, side: THREE.DoubleSide });
  const layerMats = [flat(), flat(), flat()];
  const layers = [
    { geo: starGeometry(11, 0.56, 0.3, 0), k: 1.16 },
    { geo: starGeometry(11, 0.52, 0.3, 0.02), k: 1 },
    { geo: starGeometry(9, 0.5, 0.35, 0.04), k: 0.6 },
  ];
  const flashes = Array.from({ length: FLASHES }, () => {
    const g = new THREE.Group();
    layers.forEach((l, i) => {
      const m = new THREE.Mesh(l.geo, layerMats[i]);
      m.scale.setScalar(l.k); // con tinta: tapa el contorno del kart que queda detrás
      g.add(m);
    });
    g.visible = false;
    g.name = 'hit-flash';
    scene.add(g);
    return { g, t: Infinity, size: 1, roll: 0, x: 0, y: 0, z: 0, kart: 0, dx: 0, dz: 0 };
  });
  let nextFlash = 0;

  const shardMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const shardMesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.075), shardMat, SHARDS);
  const starMat = new THREE.MeshBasicMaterial({ color: 0xffd23c, side: THREE.DoubleSide });
  const starBackMat = new THREE.MeshBasicMaterial({ color: 0x1c120c, side: THREE.DoubleSide });
  const starMesh = new THREE.InstancedMesh(starGeometry(5, 0.45, 0, 0.012), starMat, STARS * MAX_KARTS);
  const starBack = new THREE.InstancedMesh(starGeometry(5, 0.52, 0, 0), starBackMat, STARS * MAX_KARTS);
  for (const m of [shardMesh, starMesh, starBack]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.userData.noInk = true;
    scene.add(m);
  }
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < SHARDS; i++) shardMesh.setMatrixAt(i, zero);
  for (let i = 0; i < STARS * MAX_KARTS; i++) for (const m of [starMesh, starBack]) m.setMatrixAt(i, zero);
  const shards = Array.from({ length: SHARDS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, floor: 0, life: 0 }));
  let nextShard = 0;
  const core = new THREE.Color();
  const mid = new THREE.Color();
  const setTheme = (id: string): void => {
    const t = THEMES[id] ?? THEMES['nave-quemada'];
    layerMats.forEach((m, i) => m.color.setHex(t[i]));
    mid.setHex(t[1]);
    core.setHex(t[2]);
    for (let i = 0; i < SHARDS; i++) shardMesh.setColorAt(i, i % 3 ? mid : core);
    if (shardMesh.instanceColor) shardMesh.instanceColor.needsUpdate = true;
  };
  setTheme('');

  const karts: Track[] = [];
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const size = new THREE.Vector3();
  let time = 0;

  // `nx, nz`: hacia el obstáculo; las chispas salen para el otro lado.
  const burst = (kart: number, f: KartFrame, nx: number, nz: number, u: number): void => {
    const [x, y, z] = [f.x + nx * 0.85, f.y + 0.6, f.z + nz * 0.85];
    if (flashes.some((o) => o.t < 0.08 && Math.hypot(o.x - x, o.z - z) < 1.6)) return; // el otro kart del mismo choque
    const o = flashes[nextFlash++ % FLASHES];
    Object.assign(o, { t: 0, size: hitConfig.size[0] + (hitConfig.size[1] - hitConfig.size[0]) * u, roll: Math.random() * Math.PI, x, y, z, kart, dx: nx * 0.85, dz: nz * 0.85 });
    const n = Math.round((6 + 12 * u) * quality.particleScale);
    for (let i = 0; i < n; i++) {
      const s = shards[nextShard++ % SHARDS];
      const a = Math.atan2(-nz, -nx) + (Math.random() - 0.5) * 2.6;
      const v = (2.5 + Math.random() * 4) * (0.7 + 0.6 * u);
      Object.assign(s, { x, y, z, vx: f.vx * 0.7 + Math.cos(a) * v, vy: 1.5 + Math.random() * 4, vz: f.vz * 0.7 + Math.sin(a) * v, floor: f.y + 0.06, life: SHARD_LIFE * (0.6 + 0.4 * Math.random()) });
    }
  };

  return {
    setTheme,
    clear(): void {
      karts.length = 0;
      for (const o of flashes) o.t = Infinity;
      for (const s of shards) s.life = 0;
    },
    update(frames: readonly KartFrame[], dt: number, camera: THREE.Camera): void {
      time += dt;
      const eye = camera.position;
      let starsMoved = false;
      frames.forEach((f, i) => {
        if (i >= MAX_KARTS) return;
        const k = (karts[i] ??= { impact: f.impact, airborne: f.airborne, spinning: f.spinning, vx: f.vx, vz: f.vz, wait: 0, due: NaN, power: 0, fromX: 0, fromZ: 0, stars: 0, dizzy: 0 });
        const near = Math.hypot(f.x - eye.x, f.z - eye.z) < hitConfig.reach;
        k.wait = Math.max(0, k.wait - dt);
        const landed = k.airborne && !f.airborne; // caer también cuenta como impact: eso ya lo muestra la suspensión
        const spun = f.spinning && !k.spinning;
        const hit = f.impact > k.impact + 1 && f.impact >= hitConfig.min && !landed;
        if ((hit || spun) && !f.respawning && near && k.wait === 0) {
          k.wait = hitConfig.rest;
          k.due = 1 / 60; // un paso después ya se sabe para dónde salió, y de ahí dónde estaba el obstáculo
          k.power = Math.max(spun ? 8 : 0, f.impact);
          k.fromX = k.vx;
          k.fromZ = k.vz;
        }
        if (k.due <= 0) {
          k.due = NaN;
          let [nx, nz] = [k.fromX - f.vx, k.fromZ - f.vz];
          const d = Math.hypot(nx, nz);
          if (d > 0.5) [nx, nz] = [nx / d, nz / d];
          else [nx, nz] = [Math.sin(f.heading), Math.cos(f.heading)];
          burst(i, f, nx, nz, Math.min(1, (k.power - hitConfig.min) / (hitConfig.full - hitConfig.min)));
        } else k.due -= dt;
        k.impact = f.impact;
        k.airborne = f.airborne;
        k.spinning = f.spinning;
        k.vx = f.vx;
        k.vz = f.vz;

        k.dizzy = f.respawning ? 0 : f.spinning ? hitConfig.dizzy : Math.max(0, k.dizzy - dt);
        const want = k.dizzy > 0.15 && near ? 1 : 0;
        if (k.stars === 0 && want === 0) return;
        k.stars = Math.max(0, Math.min(1, k.stars + (want ? 1 : -1) * dt * 7));
        starsMoved = true;
        for (let s = 0; s < STARS; s++) {
          const a = time * STAR_RATE + (s / STARS) * Math.PI * 2;
          pos.set(f.x + Math.cos(a) * STAR_R, f.y + f.spinHop + STAR_Y + 0.07 * Math.sin(a * 2 + s), f.z + Math.sin(a) * STAR_R);
          quat.copy(camera.quaternion).multiply(rollBy(Math.sin(time * 9 + s) * 0.35));
          const r = 0.15 * k.stars;
          starMesh.setMatrixAt(i * STARS + s, m4.compose(pos, quat, size.setScalar(r)));
          starBack.setMatrixAt(i * STARS + s, m4.compose(pos, quat, size.setScalar(r * 1.42)));
        }
      });
      if (starsMoved) starMesh.instanceMatrix.needsUpdate = starBack.instanceMatrix.needsUpdate = true;

      for (const o of flashes) {
        o.t += dt;
        const u = o.t / hitConfig.time;
        o.g.visible = u < 1;
        if (u >= 1) continue;
        // Viaja con el kart: quieto en el lugar, la cámara lo atravesaba.
        const f = frames[o.kart];
        if (f) {
          o.x = f.x + o.dx;
          o.y = f.y + 0.6;
          o.z = f.z + o.dz;
        }
        // Aparece de golpe, pasado de tamaño, y se cierra rápido.
        const k = u < 0.25 ? 0.6 + 2.2 * u : u < 0.55 ? 1.15 - (u - 0.25) * 0.5 : (1 - u) / 0.45;
        pos.set(eye.x - o.x, eye.y - o.y, eye.z - o.z).normalize().multiplyScalar(TOWARD);
        o.g.position.set(o.x + pos.x, o.y + pos.y, o.z + pos.z);
        o.g.quaternion.copy(camera.quaternion).multiply(rollBy(o.roll + u * 0.3));
        o.g.scale.setScalar(o.size * k);
      }

      let flying = false;
      shards.forEach((s, i) => {
        if (s.life <= 0) return;
        flying = true;
        s.life -= dt;
        s.vy -= 16 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        if (s.y < s.floor && s.vy < 0) {
          s.y = s.floor;
          s.vy *= -0.4;
        }
        quat.setFromEuler(euler.set(s.life * 19, s.life * 23, i));
        shardMesh.setMatrixAt(i, m4.compose(pos.set(s.x, s.y, s.z), quat, size.setScalar(Math.max(0, s.life / SHARD_LIFE))));
      });
      if (flying) shardMesh.instanceMatrix.needsUpdate = true;
    },
  };
}

const axisZ = new THREE.Vector3(0, 0, 1);
const rollQuat = new THREE.Quaternion();
const rollBy = (a: number): THREE.Quaternion => rollQuat.setFromAxisAngle(axisZ, a);
