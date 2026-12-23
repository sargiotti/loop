// Festejo al embocar: sale del Hoyo. Onda en el pasto y estrellas siempre; papelitos con par o mejor; haz de luz bajo par.
import * as THREE from 'three';
import { quality } from '../../render/quality';

const STARS = 24;
const PAPER = quality.level === 'low' ? 70 : 130;
const COLORS = [0xffd45c, 0xf6efe0, 0xd8413a, 0x3fc1b0, 0xff9a5a];
const G = 5.2; // m/s²: los papelitos caen más lento que una pelota
export type Cheer = 0 | 1 | 2 | 3; // sobre el par · par · bajo el par · hoyo en uno

export function createHoledFx(scene: THREE.Scene) {
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);
  const noInk = <T extends THREE.Object3D>(o: T): T => {
    o.userData.noInk = true;
    o.frustumCulled = false;
    root.add(o);
    return o;
  };

  const rings = [0, 0.16].map((delay) => {
    const mat = new THREE.MeshBasicMaterial({ color: delay ? 0xffd45c : 0xffffff, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const m = noInk(new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48), mat));
    m.renderOrder = 4;
    return { m, mat, delay };
  });

  // Estrellas con borde de tinta, siempre de frente.
  const starGeo = new THREE.BufferGeometry();
  const vel = new Float32Array(STARS * 3);
  const look = new Float32Array(STARS * 3); // tamaño, giro, demora
  starGeo.setAttribute('position', new THREE.BufferAttribute(vel, 3));
  starGeo.setAttribute('aLook', new THREE.BufferAttribute(look, 3));
  const starU = { uT: { value: 0 }, uPx: { value: 1 } };
  noInk(new THREE.Points(starGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: starU,
    vertexShader: `attribute vec3 aLook; uniform float uT, uPx; varying float vA, vR; void main() {
      float t = max(0.0, uT - aLook.z); vec3 p = position * (1.0 - exp(-2.2 * t)) / 2.2; p.y -= 1.5 * t * t;
      vA = step(0.001, t) * (1.0 - smoothstep(0.55, 1.05, t)); vR = aLook.y + t * 3.0 * sign(aLook.y - 3.0);
      vec4 m = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * m;
      gl_PointSize = vA > 0.0 ? aLook.x * (1.0 - 0.5 * smoothstep(0.3, 1.0, t)) * uPx / -m.z : 0.0; }`,
    fragmentShader: `varying float vA, vR; void main() { vec2 p = (gl_PointCoord - 0.5) * 2.0; p = mat2(cos(vR), -sin(vR), sin(vR), cos(vR)) * p;
      float a = mod(atan(p.x, p.y) + 0.6283, 1.2566) - 0.6283; vec2 q = length(p) * vec2(abs(sin(a)), cos(a));
      float d = dot(q - vec2(0.0, 0.92), normalize(vec2(0.62, 0.36)));
      if (d > 0.0 || vA < 0.02) discard;
      gl_FragColor = vec4(d > -0.17 ? vec3(0.1, 0.09, 0.08) : vec3(1.0, 0.83, 0.36), vA); }`,
  })));

  const paperMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const paper = noInk(new THREE.InstancedMesh(new THREE.PlaneGeometry(0.052, 0.032), paperMat, PAPER));
  COLORS.forEach((c, k) => {
    for (let i = k; i < PAPER; i += COLORS.length) paper.setColorAt(i, new THREE.Color(c));
  });
  const bits = Array.from({ length: PAPER }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, a: 0, b: 0, spin: 0, wait: 0 }));

  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uA: { value: 0 } },
    vertexShader: 'varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vU; uniform float uA; void main() { gl_FragColor = vec4(vec3(1.0, 0.86, 0.5) * uA * pow(1.0 - vU.y, 1.6), 1.0); }',
  });
  const beam = noInk(new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.12, 2.6, 24, 1, true).translate(0, 1.3, 0), beamMat));

  let at = -1; // s desde que se pidió; negativo = apagado
  let wait = 0;
  let cheer: Cheer = 0;
  let shown = 0;
  const o = new THREE.Object3D();
  const rand = (a: number, b: number): number => a + Math.random() * (b - a);

  return {
    // `delay`: lo que tarda la pelota en tocar el fondo.
    fire(p: { x: number; y: number; z: number }, normal: { x: number; y: number; z: number }, level: Cheer, delay: number): void {
      root.position.set(p.x, p.y, p.z);
      for (const r of rings) r.m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(normal.x, normal.y, normal.z));
      [cheer, wait, at] = [level, delay, 0];
      const lit = [6, 10, 16, STARS][level];
      for (let i = 0; i < STARS; i++) {
        const a = rand(0, Math.PI * 2);
        const out = rand(0.8, 2.3);
        vel.set([Math.cos(a) * out, rand(2, 4.2), Math.sin(a) * out], i * 3);
        look.set([i < lit ? rand(55, 115) : 0, rand(0, 6), rand(0, 0.2)], i * 3);
      }
      starGeo.attributes.position.needsUpdate = starGeo.attributes.aLook.needsUpdate = true;
      shown = Math.round(PAPER * [0, 0.4, 0.8, 1][level]);
      bits.forEach((b, i) => {
        const a = rand(0, Math.PI * 2);
        const out = rand(0.2, 1.5);
        Object.assign(b, { x: 0, y: 0, z: 0, vx: Math.cos(a) * out, vz: Math.sin(a) * out, vy: rand(3, 6.4), a: rand(0, 6), b: rand(0, 6), spin: rand(5, 11), wait: level === 3 ? (i % 3) * 0.45 : level === 2 ? (i % 2) * 0.3 : 0 });
      });
      paper.count = shown;
    },
    stop(): void {
      at = -1;
      root.visible = false;
    },
    update(dt: number, height: number): void {
      if (at < 0) return;
      at += dt;
      const t = at - wait;
      root.visible = t > 0;
      if (t <= 0) return;
      for (const r of rings) {
        const k = Math.min(1, Math.max(0, t - r.delay) / 0.85);
        r.m.scale.setScalar(0.14 + (1 - (1 - k) ** 3) * (cheer >= 2 ? 1.5 : 1));
        r.mat.opacity = k > 0 ? 0.7 * (1 - k) ** 1.5 : 0;
      }
      starU.uT.value = t;
      starU.uPx.value = height / 900;
      beam.visible = cheer >= 2 && t < 1.1;
      beamMat.uniforms.uA.value = 0.36 * Math.min(1, t / 0.08) * Math.max(0, 1 - t / 1.1) ** 1.5;
      beam.scale.set(1, 0.3 + 0.7 * Math.min(1, t / 0.18), 1);
      for (let i = 0; i < shown; i++) {
        const b = bits[i];
        const on = t > b.wait;
        if (on && b.y > -0.001) {
          const drag = Math.exp(-1.9 * dt);
          b.vx *= drag;
          b.vz *= drag;
          b.vy = Math.max(-0.75, b.vy * drag - G * dt);
          const flutter = b.vy < 0 ? 0.35 : 0;
          b.x += (b.vx + Math.cos(b.a) * flutter) * dt;
          b.z += (b.vz + Math.sin(b.a) * flutter) * dt;
          b.y += b.vy * dt;
          b.a += b.spin * dt * 0.4;
          b.b += b.spin * dt;
          if (b.y <= 0.012 && b.vy < 0) [b.y, b.b] = [-0.002, Math.PI / 2]; // quedó en el pasto
        }
        o.position.set(b.x, Math.max(0.014, b.y), b.z);
        o.rotation.set(b.b, b.a, 0);
        o.scale.setScalar(on ? 1 : 0);
        o.updateMatrix();
        paper.setMatrixAt(i, o.matrix);
      }
      paper.instanceMatrix.needsUpdate = true;
    },
  };
}
