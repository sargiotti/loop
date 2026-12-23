// Pelota, estela, sombra y mira: lo que se mueve durante un Golpe.
import * as THREE from 'three';
import type { Hole } from '../sim/hole';
import type { Ball } from '../sim/ball';
import { BALL_R, CUP_R } from '../sim/ball';
import { CUP_DEPTH } from './world';
import { px } from './resolution';
import type { Preview } from '../sim/round';

const TRAIL = 220;
const DOTS = 26;

export function createMarks(scene: THREE.Scene) {
  const group = new THREE.Group();
  scene.add(group);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x777777 }));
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
  target.add(ring, core);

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

  // Estela: cinta que mira a la cámara
  const trailGeo = new THREE.BufferGeometry();
  const trailPos = new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 3), 3);
  const trailA = new THREE.BufferAttribute(new Float32Array(TRAIL * 2), 1);
  trailGeo.setAttribute('position', trailPos);
  trailGeo.setAttribute('aA', trailA);
  trailGeo.setIndex(Array.from({ length: TRAIL - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3]).flat());
  const trailMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uColor: { value: new THREE.Color(0xffffff) } },
    vertexShader: 'attribute float aA; varying float vA; void main() { vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uColor; varying float vA; void main() { gl_FragColor = vec4(uColor, vA); }',
  });
  const trail = new THREE.Mesh(trailGeo, trailMat);
  trail.frustumCulled = false;
  group.add(ball, shade, target, dots, trail);

  const pts: THREE.Vector3[] = [];
  const up = new THREE.Vector3(0, 0, 1);
  const n = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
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

  return {
    group,
    clearTrail(perfect: boolean): void {
      pts.length = 0;
      trailMat.uniforms.uColor.value.set(perfect ? 0xffd45c : 0xffffff);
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
      const r = Math.max(0.045, d * 0.0042);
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
      lastTime = time;
      shade.visible = ball.visible && s.ball.mode !== 'holed';
      lay(shade, hole, ground, s.x, s.z, 0.02);
      const h = Math.max(0, s.y - shade.position.y);
      shade.scale.setScalar(r * (1.15 + Math.min(2.2, h * 0.08)));
      (shade.material as THREE.MeshBasicMaterial).opacity = 0.55 / (1 + h * 0.02);
      const td = camera.position.distanceTo(target.position);
      target.scale.setScalar(putting ? 0.12 : Math.max(0.6, td * 0.024) * (1 + 0.07 * Math.sin(time * 4)));

      // Estela
      if (s.ball.mode === 'air' || (s.ball.mode === 'roll' && pts.length)) {
        const l = pts[pts.length - 1];
        if (!l || l.distanceTo(a.set(s.x, ball.position.y, s.z)) > 0.35) pts.push(new THREE.Vector3(s.x, ball.position.y, s.z));
        if (pts.length > TRAIL - 1) pts.shift();
      } else if (pts.length) pts.splice(0, 4);
      trail.visible = pts.length > 1;
      if (!trail.visible) return;
      const count = pts.length;
      for (let i = 0; i < count; i++) {
        const p = pts[i];
        a.copy(pts[Math.min(count - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]);
        b.copy(camera.position).sub(p);
        const dist = b.length();
        const k = i / (count - 1);
        a.cross(b).normalize().multiplyScalar(Math.max(0.015, dist * 0.0026) * k);
        trailPos.setXYZ(i * 2, p.x + a.x, p.y + a.y, p.z + a.z);
        trailPos.setXYZ(i * 2 + 1, p.x - a.x, p.y - a.y, p.z - a.z);
        trailA.setX(i * 2, k * 0.75);
        trailA.setX(i * 2 + 1, k * 0.75);
      }
      trailPos.needsUpdate = trailA.needsUpdate = true;
      trailGeo.setDrawRange(0, (count - 1) * 6);
    },
  };
}
export type Marks = ReturnType<typeof createMarks>;
