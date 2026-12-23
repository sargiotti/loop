// Lo que se mueve en la playa sin molestar: gaviotas en ronda, veleros, tortuguitas que van al mar y cangrejos. Todo tranquilo y espaciado.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { quality } from '../../../render/quality';
import { random, smooth, YARD } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import { air, MOVE, reduced, shared } from './kit';
import type { Kit } from './kit';
import type { Scene } from './scenes';

let gull: { geometry: THREE.BufferGeometry; material: THREE.ShaderMaterial } | null = null;
function gullShape(): NonNullable<typeof gull> {
  if (gull) return gull;
  const part = (pts: number[][], tone: number[], idx: number[]): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
    g.setAttribute('flap', new THREE.Float32BufferAttribute(pts.map((p) => Math.abs(p[0])), 1));
    g.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 1));
    g.setIndex(idx);
    return g;
  };
  const wing = (s: number): THREE.BufferGeometry => part([[0, 0, 0.2], [0, 0, -0.2], [s * 0.6, 0.05, 0.24], [s * 0.6, 0.05, -0.12], [s * 1.35, 0, -0.1], [s * 1.0, 0.03, 0.12]], [0, 0, 1, 1, 2, 1], [0, 1, 2, 1, 3, 2, 2, 3, 5, 3, 4, 5]);
  const body = part([[0, 0.02, 0.62], [0.11, 0, 0.2], [-0.11, 0, 0.2], [0, 0.10, 0.22], [0, -0.1, 0.15], [0, 0.02, -0.55], [0.13, 0.02, -0.72], [-0.13, 0.02, -0.72]], [3, 0, 0, 0, 0, 0, 1, 1], [0, 1, 3, 0, 3, 2, 0, 4, 1, 0, 2, 4, 1, 5, 3, 3, 5, 2, 4, 5, 1, 2, 5, 4, 5, 6, 7]);
  const material = shared(new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime: air.time },
    vertexShader: `attribute float flap, tone; uniform float uTime; varying float vT; varying float vUp;
      void main() { vT = tone; float id = float(gl_InstanceID) * 1.7; float beat = sin(uTime * 5.2 + id) * smoothstep(-0.2, 0.7, sin(uTime * 0.45 + id)); vec3 p = position; p.y += flap * (0.12 + 0.42 * beat) * (0.5 + 0.5 * flap) * ${MOVE.toFixed(2)}; vUp = beat; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0); }`,
    fragmentShader: `varying float vT, vUp; void main() { vec3 c = vT < 0.5 ? vec3(0.95, 0.97, 1.0) : vT < 1.5 ? mix(vec3(0.95, 0.97, 1.0), vec3(0.62, 0.70, 0.78), (vT - 0.5)) : vT < 2.5 ? vec3(0.16, 0.17, 0.22) : vec3(0.98, 0.72, 0.25); gl_FragColor = vec4(c * (gl_FrontFacing ? 1.0 : 0.82), 1.0);
      #include <colorspace_fragment>
    }`,
  }));
  return (gull = { geometry: shared(mergeGeometries([wing(1), wing(-1), body])), material });
}

export function life(hole: Hole, scene: Scene, kit: Kit, seed: number): { group: THREE.Group; update(t: number, camera: THREE.Camera): void } {
  const group = new THREE.Group();
  const r = random(seed + 57);
  const [M, Q, E, P, S] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Euler(), new THREE.Vector3(), new THREE.Vector3()];
  const put = (m: THREE.InstancedMesh, i: number, x: number, y: number, z: number, pitch: number, yaw: number, roll: number, k: number): void => void m.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromEuler(E.set(pitch, yaw, roll, 'YXZ')), S.setScalar(k)));
  const flock = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, name: string, ink: boolean): THREE.InstancedMesh => {
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.name = name;
    m.frustumCulled = false;
    m.userData.noInk = !ink;
    group.add(m);
    return m;
  };
  const steps: ((t: number, eye: THREE.Vector3) => void)[] = [];
  const SEEN = quality.level === 'low' ? 80 : 110; // m: más lejos, un bicho de medio metro no se distingue

  const rounds = scene.gulls.flatMap(([x, y, high, wide, count]) => Array.from({ length: Math.ceil(count * (quality.level === 'low' ? 0.6 : 1)) }, (_, k) => ({ x: x * YARD, z: -y * YARD, high, wide, k })));
  if (rounds.length) {
    const { geometry, material } = gullShape();
    const birds = flock(geometry, material, rounds.length, 'gaviotas', false);
    steps.push((t) => rounds.forEach((g, i) => {
      const a = t * (3.6 / g.wide) * MOVE + g.k * 0.55 + g.x;
      const wide = g.wide + 3 * Math.sin(g.k * 2.1 + t * 0.21);
      put(birds, i, g.x + Math.cos(a) * wide * 1.6, g.high + 1.5 * Math.sin(t * 0.35 + g.k * 2) + g.k * 0.8, g.z + Math.sin(a) * wide, 0, Math.atan2(-Math.sin(a) * 1.6, Math.cos(a)), -0.3, 1.15);
    }));
  }

  const boat = kit.pieces.get('velero');
  if (boat && scene.boats.length) {
    const boats = flock(boat, kit.solid, scene.boats.length, 'veleros', false);
    steps.push((t) => scene.boats.forEach(([x, y], i) => {
      const a = t * 0.012 * MOVE + i * 2.3;
      put(boats, i, x * YARD + Math.cos(a) * 26, -0.15 + 0.12 * Math.sin(t * 0.9 + i) * MOVE, -y * YARD + Math.sin(a) * 12, 0.02 * Math.sin(t * 0.8 + i) * MOVE, Math.atan2(-Math.sin(a) * 26, Math.cos(a) * 12), 0.07 + 0.035 * Math.sin(t * 0.7 + i * 2) * MOVE, 1.5);
    }));
  }

  // Tortuguitas: salen de la arena, cruzan la orilla y se van nadando. Si se pide menos movimiento, quedan quietas en la arena.
  const baby = kit.pieces.get('tortuga');
  const g = { x: 0, z: 0 };
  const toSea = (x: number, z: number): void => {
    g.x = hole.field('land', x + 2, z) - hole.field('land', x - 2, z);
    g.z = hole.field('land', x, z + 2) - hole.field('land', x, z - 2);
    const l = Math.hypot(g.x, g.z) || 1;
    [g.x, g.z] = [g.x / l, g.z / l];
  };
  if (baby && scene.nests.length) {
    const each = quality.level === 'low' ? 2 : 4;
    const mat = kit.solid.clone();
    mat.customProgramCacheKey = () => 'golf-baby';
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = air.time;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  float fin = smoothstep(0.28, 0.7, abs(position.x)), beat = uTime * 4.2 + float(gl_InstanceID) * 1.9 + (position.x > 0.0 ? 0.0 : 0.9);
  transformed.y += fin * (0.10 + 0.12 * sin(beat)) * ${MOVE.toFixed(2)}; transformed.z += fin * 0.16 * cos(beat) * ${MOVE.toFixed(2)};`);
    };
    const track = scene.nests.flatMap(([px, py]) => Array.from({ length: each }, (_, k) => {
      // De donde dice la escena, hasta la arena seca más cercana a la orilla.
      let [x, z] = [px * YARD + (r() - 0.5) * 9, -py * YARD + (r() - 0.5) * 9];
      for (let i = 0; i < 60; i++) {
        const land = hole.field('land', x, z);
        if (land > -11 && land < -8) break;
        toSea(x, z);
        x += g.x * (land < -9.5 ? 1 : -1);
        z += g.z * (land < -9.5 ? 1 : -1);
      }
      toSea(x, z);
      return { x, z, dx: g.x, dz: g.z, late: k * 9 + r() * 7, size: 0.5 + r() * 0.16, wobble: r() * 6 };
    }));
    const babies = flock(baby, mat, track.length, 'tortuguitas', true);
    babies.castShadow = quality.level === 'high';
    const TRIP = 46; // s
    steps.push((t, eye) => {
      let n = 0;
      for (const b of track) {
        if (Math.hypot(b.x - eye.x, b.z - eye.z) > SEEN) continue;
        const u = reduced ? 0.12 : ((t + b.late) % TRIP) / TRIP;
        const d = u * 19;
        const side = Math.sin(u * 9 + b.wobble) * 0.5;
        const [x, z] = [b.x + b.dx * d - b.dz * side, b.z + b.dz * d + b.dx * side];
        put(babies, n++, x, Math.max(hole.height(x, z), -0.13) + 0.02, z, 0, Math.atan2(b.dx, b.dz) + Math.cos(u * 9 + b.wobble) * 0.2, 0, b.size * smooth(0, 0.05, u) * smooth(1, 0.94, u));
      }
      babies.count = n;
      babies.visible = n > 0;
    });
  }

  const crab = kit.pieces.get('cangrejo');
  if (crab && scene.nests.length && quality.level === 'high') {
    const home = scene.nests.map(([px, py]) => {
      let [x, z] = [px * YARD + 7, -py * YARD - 6];
      for (let i = 0; i < 60; i++) {
        const land = hole.field('land', x, z);
        if (land > -8 && land < -5) break;
        toSea(x, z);
        x += g.x * (land < -6.5 ? 1 : -1);
        z += g.z * (land < -6.5 ? 1 : -1);
      }
      toSea(x, z);
      return { x, z, dx: g.x, dz: g.z };
    });
    const crabs = flock(crab, kit.solid, home.length, 'cangrejos', true);
    crabs.castShadow = true;
    // Camina de costado un tramo, se queda y vuelve.
    steps.push((t, eye) => {
      let n = 0;
      home.forEach((c, i) => {
        if (Math.hypot(c.x - eye.x, c.z - eye.z) > SEEN) return;
      const u = ((t * 0.06 * MOVE + i * 0.37) % 1) * 2;
      const way = smooth(0.1, 0.55, u) - smooth(1.1, 1.55, u);
      const walking = (u > 0.1 && u < 0.55) || (u > 1.1 && u < 1.55) ? 1 : 0;
      const [x, z] = [c.x - c.dz * way * 5, c.z + c.dx * way * 5];
      put(crabs, n++, x, hole.height(x, z) + 0.03 * Math.abs(Math.sin(t * 9)) * walking, z, 0, Math.atan2(c.dx, c.dz), 0.05 * Math.sin(t * 9) * walking, 0.55);
      });
      crabs.count = n;
      crabs.visible = n > 0;
    });
  }
  const moving = group.children as THREE.InstancedMesh[];
  return {
    group,
    update(t, camera) {
      for (const s of steps) s(t, camera.position);
      for (const m of moving) m.instanceMatrix.needsUpdate = true;
    },
  };
}
