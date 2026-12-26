// Pelota, estela, sombra y mira: lo que se mueve durante un Golpe.
import * as THREE from 'three';
import type { Hole } from '../sim/hole';
import type { Ball } from '../sim/ball';
import { BALL_R, CUP_R } from '../sim/ball';
import { CUP_DEPTH } from './world';
import { px } from './resolution';
import type { Preview } from '../sim/round';
import { createPuttLine } from './putt-line';
import { createTrail, recede } from './trail';

// Pelota blanca con puntos negros, como los hoyuelos de una de verdad: pocos y grandes, así de lejos se ve que gira.
const DIMPLES = 62;
function ballTexture(): THREE.CanvasTexture {
  const [w, h] = [1024, 512];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  const size = 0.118; // radio de cada punto, en radianes
  const img = g.getImageData(0, 0, w, h);
  const at = Array.from({ length: DIMPLES }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / DIMPLES;
    const a = i * Math.PI * (3 - Math.sqrt(5)); // espiral: quedan todos a la misma distancia
    return [Math.sqrt(1 - y * y) * Math.cos(a), y, Math.sqrt(1 - y * y) * Math.sin(a)];
  });
  for (let j = 0; j < h; j++) {
    const b = ((j + 0.5) / h) * Math.PI;
    for (let i = 0; i < w; i++) {
      const a = ((i + 0.5) / w) * Math.PI * 2;
      const [x, y, z] = [Math.cos(a) * Math.sin(b), Math.cos(b), Math.sin(a) * Math.sin(b)];
      let near = -1;
      for (const p of at) near = Math.max(near, p[0] * x + p[1] * y + p[2] * z);
      const d = Math.acos(Math.min(1, near)) / size;
      if (d > 1.3) continue;
      // Negro en el fondo, con el borde apenas gris: parece hundido y no una mancha pintada.
      const ink = d < 1 ? 1 - 0.18 * d ** 3 : Math.max(0, 1 - (d - 1) / 0.16) * 0.82;
      const rim = d >= 1 ? 0.08 * (1.3 - d) : 0;
      for (let n = 0; n < 3; n++) img.data[(j * w + i) * 4 + n] = Math.round(255 - (255 - [22, 24, 34][n]) * ink - 255 * rim);
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

const DOTS = 26;

export function createMarks(scene: THREE.Scene) {
  const group = new THREE.Group();
  scene.add(group);
  const skin = ballTexture();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshLambertMaterial({ map: skin, emissive: 0x777777, emissiveMap: skin }));
  ball.castShadow = true;
  ball.userData.noInk = true;
  const flat = (geo: THREE.BufferGeometry, color: number, opacity: number): THREE.Mesh => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    m.renderOrder = 3;
    return m;
  };
  const shade = flat(new THREE.CircleGeometry(1, 20), 0x101418, 0.5);
  const ring = flat(new THREE.RingGeometry(0.78, 1, 40), 0xffffff, 0.95);
  const core = flat(new THREE.CircleGeometry(0.18, 20), 0xffffff, 0.95);
  const target = new THREE.Group();
  const edge = flat(new THREE.RingGeometry(0.68, 1.1, 40), 0x1a2b6b, 0.8); // el mismo borde azul de los puntitos: sobre el pasto claro el blanco solo no se veía
  const dot = flat(new THREE.CircleGeometry(0.28, 20), 0x1a2b6b, 0.8);
  edge.renderOrder = dot.renderOrder = 2;
  target.add(edge, dot, ring, core);

  // Puntitos del recorrido
  const dotGeo = new THREE.BufferGeometry();
  const dotPos = new THREE.BufferAttribute(new Float32Array(DOTS * 3), 3);
  dotGeo.setAttribute('position', dotPos);
  const dotMat = new THREE.PointsMaterial({ color: 0xffffff, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false });
  dotMat.onBeforeCompile = (s) => {
    // Redondos y con un borde azul: contra una nube, el blanco solo no se veía.
    s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `float r = length(gl_PointCoord - 0.5);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.17, 0.42), smoothstep(0.27, 0.34, r));
      diffuseColor.a *= 1.0 - smoothstep(0.42, 0.5, r);`);
  };
  const dots = new THREE.Points(dotGeo, dotMat);
  dots.frustumCulled = false;

  const trail = createTrail(220);
  const rolled = createPuttLine();
  group.add(ball, shade, target, dots, trail.mesh, rolled.mesh);

  const up = new THREE.Vector3(0, 0, 1);
  const n = new THREE.Vector3();
  type Ground = (x: number, z: number) => number;
  const lay = (o: THREE.Object3D, hole: Hole, ground: Ground, x: number, z: number, lift: number): void => {
    hole.normal(x, z, n);
    const y = Math.max(0, ground(x, z));
    if (y === 0) n.set(0, 1, 0);
    o.position.set(x + n.x * lift, y + n.y * lift, z + n.z * lift);
    o.quaternion.setFromUnitVectors(up, n);
  };

  // Adentro de la copa la pelota sigue viva: pega en las paredes, pica en el fondo y se queda ahí. Es solo dibujo: el Hoyo ya terminó.
  const last = new THREE.Vector3();
  const vel = new THREE.Vector3();
  let lastTime = 0;
  let away = 0; // 1 = la pelota se mueve
  let inCup = false;
  function rattle(dt: number, x: number, y: number, z: number, r: number): void {
    for (let left = Math.min(dt, 0.05); left > 0; left -= 1 / 240) {
      const h = Math.min(left, 1 / 240);
      vel.y -= 9.8 * h;
      last.addScaledVector(vel, h);
      const [dx, dz] = [last.x - x, last.z - z];
      const d = Math.hypot(dx, dz);
      const free = last.y > y ? CUP_R - 0.005 : CUP_R - r;
      if (d > free) {
        const [nx, nz] = [dx / d, dz / d];
        const out = vel.x * nx + vel.z * nz;
        if (out > 0) {
          vel.x -= 1.45 * out * nx;
          vel.z -= 1.45 * out * nz;
        }
        [last.x, last.z] = [x + nx * free, z + nz * free];
      }
      if (last.y < y - CUP_DEPTH + r) {
        last.y = y - CUP_DEPTH + r;
        vel.set(vel.x * 0.6, vel.y < -0.4 ? -vel.y * 0.38 : 0, vel.z * 0.6);
      }
    }
  }

  // Giro de la pelota. Rueda sin patinar; en el aire, el efecto que se le dio. De muy rápido no se vería para dónde va: tiene un tope.
  const omega = new THREE.Vector3();
  const want = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  let bounced = false;
  let falling = false;
  const capped = (w: number): number => 20 * Math.tanh(w / 20);
  function spin(dt: number, s: Ball, r: number): void {
    if (dt <= 0) return;
    const [vx, vz] = s.mode === 'holed' ? [vel.x, vel.z] : [s.vx, s.vz];
    const v = Math.hypot(vx, vz);
    if (s.mode === 'air') {
      bounced ||= falling && s.vy > 0;
      falling = s.vy < 0;
    } else [bounced, falling] = [s.mode === 'roll', false];
    const still = s.mode === 'rest' || s.mode === 'lost' || v < 1e-3;
    const forward = still ? 0 : s.mode === 'float' ? 1.6 : s.mode !== 'air' || bounced ? capped(v / r) : s.top > 0.1 ? 8 + 12 * s.top : -13 + 7 * s.top;
    want.set(vz, 0, -vx).multiplyScalar(still ? 0 : forward / v);
    if (s.mode === 'air' && !bounced) want.y = -12 * s.side;
    omega.lerp(want, 1 - Math.exp(-(still ? 30 : 14) * dt));
    const w = omega.length();
    if (w > 0.01) ball.quaternion.premultiply(turn.setFromAxisAngle(want.copy(omega).divideScalar(w), w * dt)).normalize();
  }

  return {
    group,
    ball,
    clearTrail(perfect: boolean): void {
      trail.clear();
      rolled.clear();
      trail.color.set(perfect ? 0xffd45c : 0xffffff);
    },
    // Después de pegar queda solo el anillo donde se apuntó: se ve cuánto se abrió la pelota.
    aim(p: Preview | null, hole: Hole, ground: Ground, putting: boolean, struck = false): void {
      target.visible = p !== null && !(struck && putting);
      dots.visible = p !== null && !struck;
      if (!p) return;
      lay(target, hole, ground, p.x, p.z, 0.04);
      // En un celular el recorrido por el aire se ve casi derecho y los puntitos se encimaban.
      const count = Math.min(innerWidth < 600 && !putting ? 15 : DOTS, p.path.length);
      for (let i = 0; i < count; i++) {
        const q = p.path[Math.floor((i * (p.path.length - 1)) / Math.max(1, count - 1))];
        dotPos.setXYZ(i, q[0], q[1] + (putting ? 0.03 : 0), q[2]);
      }
      dotPos.needsUpdate = true;
      dotGeo.setDrawRange(1, count - 1);
    },
    update(s: { ball: Ball; x: number; y: number; z: number }, hole: Hole, ground: Ground, camera: THREE.Camera, time: number, putting: boolean): void {
      dotMat.size = (innerWidth < 600 ? 5.4 : 6.5) * px.value;
      // Cerca del piso se apoya en el suelo que se ve, no en el de la física.
      const real = hole.height(s.x, s.z);
      const seen = (ground(s.x, s.z) - real) * (1 - Math.min(1, Math.max(0, s.y - real - 0.3) / 1.7));
      ball.position.set(s.x, s.y + (s.ball.mode === 'float' ? 0 : seen), s.z);
      const d = camera.position.distanceTo(ball.position);
      // Quieta se ve siempre del mismo tamaño, así se la encuentra desde el ojo de águila; en movimiento se achica al alejarse.
      const still = s.ball.mode === 'rest' || s.ball.mode === 'holed';
      away = still ? away * Math.exp(-6 * Math.max(0, time - lastTime)) : 1;
      const r = Math.max(0.045, d * 0.0042 * (1 + (recede(d) - 1) * away));
      ball.scale.setScalar(r);
      ball.position.y += r - BALL_R;
      if (s.ball.mode === 'holed') {
        const small = Math.min(r, 0.06);
        if (!inCup) vel.clampLength(0, 2.6);
        inCup = true;
        rattle(time - lastTime, hole.pin.x, ground(hole.pin.x, hole.pin.z), hole.pin.z, small);
        ball.scale.setScalar(small);
        ball.position.copy(last);
        ball.visible = true;
      } else {
        inCup = false;
        if (time > lastTime) vel.copy(ball.position).sub(last).divideScalar(time - lastTime);
        last.copy(ball.position);
        ball.visible = s.ball.mode !== 'lost';
      }
      const dt = Math.min(0.05, time - lastTime);
      spin(dt, s.ball, ball.scale.x);
      const rolling = putting && s.ball.mode === 'roll';
      if (rolling) rolled.roll(s.x, ground(s.x, s.z), s.z, hole.normal(s.x, s.z, n));
      rolled.update(dt, rolling);
      lastTime = time;
      shade.visible = ball.visible && s.ball.mode !== 'holed';
      lay(shade, hole, ground, s.x, s.z, 0.02);
      const h = Math.max(0, s.y - shade.position.y);
      shade.scale.setScalar(r * (1.15 + Math.min(2.2, h * 0.08)));
      const shadow = shade.material as THREE.MeshBasicMaterial;
      shadow.opacity = 0.55 / (1 + h * 0.02);
      // Sobre la nube, blanco con blanco no se ve: viaja adentro de un hueco azul.
      const milky = s.ball.mode === 'ride' || (s.ball.mode === 'roll' && hole.world === 'sky' && hole.surface(s.x, s.z) === 'path');
      shadow.color.set(milky ? 0x1f5fc4 : 0x101418);
      if (milky) {
        if (s.ball.mode === 'ride') {
          shade.position.set(s.x, s.y + 0.03, s.z);
          shade.quaternion.setFromUnitVectors(up, n.set(0, 1, 0));
        }
        shade.scale.setScalar(Math.max(r * 2.6, 0.16));
        shadow.opacity = 0.8;
      }
      const td = camera.position.distanceTo(target.position);
      target.scale.setScalar(putting ? 0.12 : Math.max(0.6, td * 0.03) * (1 + 0.07 * Math.sin(time * 4)));

      if (s.ball.mode === 'air' || (s.ball.mode === 'roll' && trail.length)) trail.push(s.x, ball.position.y, s.z);
      else trail.fade();
      trail.update(camera, true);
    },
  };
}
export type Marks = ReturnType<typeof createMarks>;
