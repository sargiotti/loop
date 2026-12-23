// Lo que se ve de un Hoyo (G-01, en gris): terreno con los pisos marcados, mar, corriente, palmeras simples, bandera y grilla del green.
// Se arma entero al entrar al Hoyo y se libera al salir.
import * as THREE from 'three';
import { quality } from '../../render/quality';
import { BEACH, clamp, smooth, TEE_R } from '../sim/hole';
import type { Hole } from '../sim/hole';
import { CUP_R } from '../sim/ball';

const TILE = 32;
const PALETTE = {
  rough: 0x8b948a, fairway: 0xb9c2b1, green: 0xd3dfcb, fringe: 0xaeb9a6, sand: 0xe3dccb, bunker: 0xf3eee1, bed: 0x7d9198, tee: 0xc5ccbf,
};
const v3 = (hex: number): THREE.Color => new THREE.Color(hex);

export interface World {
  group: THREE.Group;
  setGrid(on: boolean): void; // caída del green
  setWind(angle: number, speed: number): void;
  update(time: number, camera: THREE.Camera): void;
  dispose(): void;
}

function fieldTextures(hole: Hole): { a: THREE.DataTexture; b: THREE.DataTexture } {
  const { nx, nz, fields } = hole;
  const make = (names: (keyof Hole['fields'])[]): THREE.DataTexture => {
    const data = new Uint16Array(nx * nz * 4);
    names.forEach((n, c) => {
      const f = fields[n];
      for (let i = 0; i < f.length; i++) data[i * 4 + c] = THREE.DataUtils.toHalfFloat(clamp(f[i], -60, 60));
    });
    const t = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  return { a: make(['land', 'fairway', 'green', 'bunker']), b: make(['stream']) };
}

function terrain(hole: Hole, tex: ReturnType<typeof fieldTextures>): THREE.Group {
  const step = quality.level === 'low' ? 2 : 1;
  const group = new THREE.Group();
  const u = {
    uA: { value: tex.a }, uB: { value: tex.b },
    uBox: { value: new THREE.Vector4(hole.x0, hole.z0, hole.nx, hole.nz) },
    uTee: { value: new THREE.Vector2(hole.tee.x, hole.tee.z) },
    ...Object.fromEntries(Object.entries(PALETTE).map(([k, c]) => [`c_${k}`, { value: v3(c) }])),
  };
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  // Alfa 0 en el pase de normales: la tinta no marca las lomas del propio terreno, solo lo que está parado encima.
  mat.userData.inkNormal = new THREE.MeshNormalMaterial({ transparent: true, opacity: 0, blending: THREE.NoBlending });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'varying vec3 vW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader =
      `varying vec3 vW; uniform sampler2D uA, uB; uniform vec4 uBox; uniform vec2 uTee;
uniform vec3 ${Object.keys(PALETTE).map((k) => `c_${k}`).join(', ')};
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
` +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  vec2 fuv = (vW.xz - uBox.xy + 0.5) / uBox.zw;
  vec4 F = texture2D(uA, fuv);
  float S = texture2D(uB, fuv).r;
  float aa = clamp((fwidth(vW.x) + fwidth(vW.z)) * 0.5, 0.03, 2.0);
  #define IN(d) (1.0 - smoothstep(-aa, aa, d))
  float n = vnoise(vW.xz * 0.35) * 0.6 + vnoise(vW.xz * 1.7) * 0.4;
  float fine = 1.0 - smoothstep(0.1, 0.8, aa);
  vec3 c = c_rough * (0.9 + 0.2 * n) * (1.0 - 0.12 * fine * vnoise(vW.xz * 9.0));
  float beach = 1.0 - IN(F.x + ${BEACH.toFixed(1)} + (n - 0.5) * 2.0);
  c = mix(c, c_sand * (0.96 + 0.08 * n), beach);
  float band = smoothstep(-0.08, 0.08, sin(vW.x * 0.42)) * 0.07;
  c = mix(c, c_fairway * (0.97 + band), IN(F.y));
  c = mix(c, c_tee * (0.96 + 0.08 * step(0.5, fract(vW.x * 0.5))), IN(length(vW.xz - uTee) - ${TEE_R.toFixed(1)}));
  c = mix(c, c_fringe, IN(F.z - 2.6));
  c = mix(c, c_bunker * (0.94 + 0.08 * vnoise(vW.xz * 3.0)), IN(F.w));
  c = mix(c, c_green * (0.98 + 0.045 * step(0.5, fract(vW.x * 0.4))), IN(F.z));
  c = mix(c, c_bed, IN(S) * step(F.x, 0.0));
  c *= mix(1.0, 0.82, smoothstep(-1.5, 1.5, F.x));
  diffuseColor.rgb = c;`,
      );
  };
  const [cx, cz] = [Math.ceil((hole.nx - 1) / TILE), Math.ceil((hole.nz - 1) / TILE)];
  const n = { x: 0, y: 1, z: 0 };
  for (let tj = 0; tj < cz; tj++) {
    for (let ti = 0; ti < cx; ti++) {
      const w = Math.min(TILE, hole.nx - 1 - ti * TILE);
      const d = Math.min(TILE, hole.nz - 1 - tj * TILE);
      const [ax, az] = [hole.x0 + ti * TILE, hole.z0 + tj * TILE];
      let wet = true; // mar abierto: no hace falta dibujar el fondo
      for (let j = 0; j <= d && wet; j += 4) for (let i = 0; i <= w && wet; i += 4) wet = hole.field('land', ax + i, az + j) > 24;
      if (wet) continue;
      const [ni, nj] = [Math.ceil(w / step), Math.ceil(d / step)];
      const pos = new Float32Array((ni + 1) * (nj + 1) * 3);
      const nor = new Float32Array(pos.length);
      const index: number[] = [];
      for (let j = 0, k = 0; j <= nj; j++) {
        for (let i = 0; i <= ni; i++, k += 3) {
          const x = ax + Math.min(w, i * step);
          const z = az + Math.min(d, j * step);
          pos[k] = x;
          pos[k + 1] = hole.height(x, z);
          pos[k + 2] = z;
          hole.normal(x, z, n);
          [nor[k], nor[k + 1], nor[k + 2]] = [n.x, n.y, n.z];
          if (i < ni && j < nj) {
            const a = j * (ni + 1) + i;
            index.push(a, a + ni + 1, a + 1, a + 1, a + ni + 1, a + ni + 2);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setIndex(index);
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      group.add(m);
    }
  }
  return group;
}

const WATER_NOISE = `float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;

function sea(hole: Hole, tex: THREE.DataTexture, time: { value: number }): THREE.Mesh {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uA: { value: tex }, uBox: { value: new THREE.Vector4(hole.x0, hole.z0, hole.nx, hole.nz) }, uTime: time });
    sh.vertexShader = 'varying vec3 vW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader =
      `varying vec3 vW; uniform sampler2D uA; uniform vec4 uBox; uniform float uTime;\n${WATER_NOISE}\n` +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  float d = texture2D(uA, clamp((vW.xz - uBox.xy + 0.5) / uBox.zw, 0.002, 0.998)).r;
  float n = vnoise(vW.xz * 0.22 + uTime * 0.12) + vnoise(vW.xz * 0.5 - uTime * 0.17);
  vec3 c = mix(vec3(0.5, 0.62, 0.66), vec3(0.24, 0.36, 0.43), smoothstep(0.0, 34.0, d));
  c += 0.035 * step(1.36, n) * (1.0 - smoothstep(60.0, 220.0, length(vW - cameraPosition)));
  float wave = d - 2.6 - 1.6 * sin(uTime * 0.7 + n * 1.4);
  float foam = 1.0 - smoothstep(0.25, 0.7, abs(wave));
  foam = max(foam, (1.0 - smoothstep(0.0, 1.1, d)) * 0.8);
  diffuseColor.rgb = mix(c, vec3(0.92), foam * 0.85);
  diffuseColor.a = mix(0.62, 0.96, smoothstep(0.0, 20.0, d));`,
      );
  };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), mat);
  m.position.set(hole.tee.x, 0, hole.tee.z);
  m.userData.inkSolid = true;
  return m;
}

function stream(hole: Hole, time: { value: number }): THREE.Mesh | null {
  const p = hole.streamPath;
  if (p.length < 2) return null;
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  let s = 0;
  p.forEach((a, i) => {
    const [b, c] = [p[Math.max(0, i - 1)], p[Math.min(p.length - 1, i + 1)]];
    const l = Math.hypot(c.x - b.x, c.z - b.z) || 1;
    const [sx, sz] = [-(c.z - b.z) / l, (c.x - b.x) / l];
    if (i) s += Math.hypot(a.x - p[i - 1].x, a.z - p[i - 1].z);
    for (const k of [-1, 1]) {
      pos.push(a.x + sx * k * (a.r + 1.4), a.y, a.z + sz * k * (a.r + 1.4));
      uv.push(k * (a.r + 1.4), s);
    }
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = 'varying vec2 vF;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvF = uv;');
    sh.fragmentShader =
      `varying vec2 vF; uniform float uTime;\n${WATER_NOISE}\n` +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  float n = vnoise(vec2(vF.x * 0.9, (vF.y - uTime * 4.5) * 0.16));
  diffuseColor.rgb = mix(vec3(0.42, 0.55, 0.6), vec3(0.88), smoothstep(0.66, 0.74, n));`,
      );
  };
  const m = new THREE.Mesh(g, mat);
  m.userData.inkSolid = true;
  return m;
}

function palms(hole: Hole): THREE.Object3D[] {
  if (!hole.trees.length) return [];
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.28, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0x8c857a }), hole.trees.length);
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0x7c8a7b, flatShading: true }), hole.trees.length);
  const o = new THREE.Object3D();
  hole.trees.forEach((t, i) => {
    o.rotation.set(0, t.turn, 0);
    o.position.set(t.x, t.y - 0.3, t.z);
    o.scale.set(1, t.h + 0.3, 1);
    o.updateMatrix();
    trunk.setMatrixAt(i, o.matrix);
    o.position.y = t.y + t.h;
    o.scale.set(t.r, t.r / 1.6, t.r);
    o.updateMatrix();
    crown.setMatrixAt(i, o.matrix);
  });
  for (const m of [trunk, crown]) {
    m.castShadow = true;
    m.computeBoundingSphere();
  }
  return [trunk, crown];
}

// Caída del green: líneas cada metro y cuentas que corren cuesta abajo, más rápido donde hay más pendiente.
function slopeGrid(hole: Hole, time: { value: number }): THREE.Group {
  const line: number[] = [];
  const tint: number[] = [];
  const from: number[] = [];
  const to: number[] = [];
  const pace: number[] = [];
  const R = 30;
  const [cx, cz] = [Math.round(hole.pin.x), Math.round(hole.pin.z)];
  const at = (x: number, z: number): number => hole.height(x, z) + 0.025;
  const flat = new THREE.Color(0xffffff);
  const steep = new THREE.Color(0xff6a3c);
  const c = new THREE.Color();
  for (let i = -R; i <= R; i++) {
    for (let j = -R; j <= R; j++) {
      const [x, z] = [cx + i, cz + j];
      if (hole.field('green', x, z) > -0.2) continue;
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        if (hole.field('green', x + dx, z + dz) > -0.2) continue;
        const [ya, yb] = [at(x, z), at(x + dx, z + dz)];
        const drop = ya - yb;
        c.lerpColors(flat, steep, smooth(0.012, 0.06, Math.abs(drop)));
        line.push(x, ya, z, x + dx, yb, z + dz);
        tint.push(c.r, c.g, c.b, c.r, c.g, c.b);
        if (Math.abs(drop) < 0.004) continue;
        const [a, b] = [[x, ya, z], [x + dx, yb, z + dz]];
        from.push(...(drop > 0 ? a : b));
        to.push(...(drop > 0 ? b : a));
        pace.push(Math.abs(drop) * 22);
      }
    }
  }
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
  lines.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  const beads = new THREE.BufferGeometry();
  beads.setAttribute('position', new THREE.Float32BufferAttribute(from, 3));
  beads.setAttribute('aTo', new THREE.Float32BufferAttribute(to, 3));
  beads.setAttribute('aPace', new THREE.Float32BufferAttribute(pace, 1));
  const beadMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: time, uPx: { value: window.devicePixelRatio } },
    vertexShader: `attribute vec3 aTo; attribute float aPace; uniform float uTime, uPx; varying float vA;
      void main() { float u = fract(uTime * aPace); vec4 p = modelViewMatrix * vec4(mix(position, aTo, u) + vec3(0.0, 0.02, 0.0), 1.0);
      vA = smoothstep(0.0, 0.15, u) * (1.0 - smoothstep(0.85, 1.0, u)) * smoothstep(0.1, 0.3, aPace);
      gl_Position = projectionMatrix * p; gl_PointSize = clamp(20.0 / -p.z, 1.5, 5.0) * uPx; }`,
    fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(1.0, 0.98, 0.9, vA); }',
  });
  const g = new THREE.Group();
  const points = new THREE.Points(beads, beadMat);
  points.frustumCulled = false;
  g.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false })), points);
  g.visible = false;
  return g;
}

function flag(hole: Hole, time: { value: number }) {
  const root = new THREE.Group();
  root.position.set(hole.pin.x, hole.pin.y, hole.pin.z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.4, 8).translate(0, 1.2, 0), new THREE.MeshLambertMaterial({ color: 0xf5f2ec }));
  const breeze = { value: 0.3 };
  const clothMat = new THREE.MeshLambertMaterial({ color: 0xd8413a, side: THREE.DoubleSide });
  clothMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: time, uBreeze: breeze });
    sh.vertexShader = 'uniform float uTime, uBreeze;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `vec3 transformed = position; float k = position.x / 0.85;
  transformed.z += sin(k * 6.0 - uTime * (3.0 + 6.0 * uBreeze)) * 0.09 * k; transformed.y -= k * k * 0.42 * (1.0 - uBreeze); transformed.x *= 0.72 + 0.28 * uBreeze;`,
    );
  };
  clothMat.userData.inkNormal = new THREE.MeshBasicMaterial({ visible: false });
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.52, 14, 4).translate(0.425, 2.12, 0), clothMat);
  pole.castShadow = cloth.castShadow = true;
  root.add(pole, cloth);

  const n = hole.normal(hole.pin.x, hole.pin.z, { x: 0, y: 1, z: 0 });
  const face = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n.x, n.y, n.z));
  const cup = new THREE.Group();
  cup.position.set(hole.pin.x + n.x * 0.012, hole.pin.y + n.y * 0.012, hole.pin.z + n.z * 0.012);
  cup.quaternion.copy(face);
  const flatMat = (color: number): THREE.Material => new THREE.MeshBasicMaterial({ color, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  cup.add(new THREE.Mesh(new THREE.CircleGeometry(CUP_R, 28), flatMat(0x14171a)), new THREE.Mesh(new THREE.RingGeometry(CUP_R, CUP_R + 0.022, 28), flatMat(0xffffff)));
  cup.children.forEach((m) => (m.userData.noInk = true));
  return { root, cup, cloth, breeze };
}

const nextPaint = (): Promise<void> => new Promise((r) => (document.hidden ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))));

export async function buildWorld(hole: Hole, step: (k: number) => void): Promise<World> {
  const group = new THREE.Group();
  const time = { value: 0 };
  const tex = fieldTextures(hole);
  step(0.35);
  await nextPaint();
  group.add(terrain(hole, tex));
  step(0.8);
  await nextPaint();
  group.add(sea(hole, tex.a, time));
  const river = stream(hole, time);
  if (river) group.add(river);
  group.add(...palms(hole));
  // Silueta del volcán: hacia dónde va la Cancha.
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(46, 330, 260, 11, 1, true), new THREE.MeshLambertMaterial({ color: 0x8d9596, flatShading: true }));
  cone.position.set(hole.pin.x + 190, 118, hole.pin.z - 760);
  group.add(cone);
  const f = flag(hole, time);
  group.add(f.root, f.cup);
  const grid = slopeGrid(hole, time);
  group.add(grid);
  step(0.95);
  return {
    group,
    setGrid: (on) => void (grid.visible = on),
    setWind(angle, speed) {
      f.cloth.rotation.y = Math.PI / 2 - angle; // la tela (eje +x) mira hacia donde sopla
      f.breeze.value = clamp(speed / 5, 0.12, 1);
    },
    update(t, camera) {
      time.value = t;
      // De lejos la bandera se agranda para que se siga viendo.
      f.root.scale.setScalar(clamp(camera.position.distanceTo(f.root.position) / 42, 1, 3.6));
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        for (const x of [m.material].flat()) x?.dispose();
        (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose();
      });
      tex.a.dispose();
      tex.b.dispose();
    },
  };
}
