// Lo que se ve de un Hoyo (colores de prueba hasta el arte de G-03: arena blanca y mar turquesa): terreno con los pisos marcados, mar, corriente, palmeras simples, bandera y grilla del green.
// Se arma entero al entrar al Hoyo y se libera al salir.
import * as THREE from 'three';
import { quality } from '../../render/quality';
import { px } from './resolution';
import { BEACH, clamp, random, smooth, TEE_R } from '../sim/hole';
import type { Hole } from '../sim/hole';
import { CUP_R } from '../sim/ball';

const TILE = 32;
export const CUP_DEPTH = 0.2;
const PALETTE = {
  rough: 0x7fc572, fairway: 0xaadd8a, green: 0xbfe99c, fringe: 0x93d480, sand: 0xfdf5e4, bunker: 0xfffbf0, bed: 0x86dcd8, tee: 0xb9e496,
};
const v3 = (hex: number): THREE.Color => new THREE.Color(hex);

export interface World {
  group: THREE.Group;
  ground(x: number, z: number): number; // altura del suelo que se ve
  setGrid(ball: { x: number; z: number } | null): void; // caída del green alrededor del putt; null = apagada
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

function terrain(hole: Hole, tex: ReturnType<typeof fieldTextures>): { group: THREE.Group; ground(x: number, z: number): number } {
  const group = new THREE.Group();
  const u = {
    uA: { value: tex.a }, uB: { value: tex.b },
    uBox: { value: new THREE.Vector4(hole.x0, hole.z0, hole.nx, hole.nz) },
    uTee: { value: new THREE.Vector2(hole.tee.x, hole.tee.z) },
    uCup: { value: new THREE.Vector2(hole.pin.x, hole.pin.z) },
    ...Object.fromEntries(Object.entries(PALETTE).map(([k, c]) => [`c_${k}`, { value: v3(c) }])),
  };
  // La pieza donde está el Hoyo lleva un agujero de verdad; el resto no paga ese recorte.
  const groundMat = (cup: boolean): THREE.MeshLambertMaterial => {
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    mat.customProgramCacheKey = () => `golf-ground${cup ? '-cup' : ''}`;
    // Alfa 0 en el pase de normales: la tinta no marca las lomas del propio terreno, solo lo que está parado encima.
    const inkless = new THREE.MeshNormalMaterial({ transparent: true, opacity: 0, blending: THREE.NoBlending });
    mat.userData.inkNormal = inkless;
    const withPlace = (sh: { vertexShader: string }): void => {
      sh.vertexShader = 'varying vec3 vW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    };
    const pierce = cup ? `\n  if (distance(vW.xz, uCup) < ${CUP_R.toFixed(3)}) discard;` : '';
    if (cup) {
      inkless.customProgramCacheKey = () => 'golf-ink-cup';
      inkless.onBeforeCompile = (sh) => {
        sh.uniforms.uCup = u.uCup;
        withPlace(sh);
        sh.fragmentShader = 'varying vec3 vW; uniform vec2 uCup;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>${pierce}`);
      };
    }
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      withPlace(sh);
      sh.fragmentShader =
        `varying vec3 vW; uniform sampler2D uA, uB; uniform vec4 uBox; uniform vec2 uTee, uCup;
uniform vec3 ${Object.keys(PALETTE).map((k) => `c_${k}`).join(', ')};
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
` +
        sh.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>${pierce}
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
    return mat;
  };
  const [plain, pierced] = [groundMat(false), groundMat(true)];
  const [cx, cz] = [Math.ceil((hole.nx - 1) / TILE), Math.ceil((hole.nz - 1) / TILE)];
  const steps = new Uint8Array(cx * cz);
  const n = { x: 0, y: 1, z: 0 };
  for (let tj = 0; tj < cz; tj++) {
    for (let ti = 0; ti < cx; ti++) {
      const w = Math.min(TILE, hole.nx - 1 - ti * TILE);
      const d = Math.min(TILE, hole.nz - 1 - tj * TILE);
      const [ax, az] = [hole.x0 + ti * TILE, hole.z0 + tj * TILE];
      let wet = true; // mar abierto: no hace falta dibujar el fondo
      let fine = quality.level === 'high'; // en calidad baja, el detalle solo donde se juega de cerca
      for (let j = 0; j <= d; j += 4) {
        for (let i = 0; i <= w; i += 4) {
          const [x, z] = [ax + i, az + j];
          wet &&= hole.field('land', x, z) > 24;
          fine ||= hole.field('green', x, z) < 14 || hole.field('bunker', x, z) < 4 || hole.field('stream', x, z) < 12 || Math.hypot(x - hole.tee.x, z - hole.tee.z) < 20;
        }
      }
      const step = (steps[tj * cx + ti] = fine ? 1 : 2);
      if (wet) continue;
      const [ni, nj] = [Math.ceil(w / step), Math.ceil(d / step)];
      const row = ni + 1;
      const pos: number[] = [];
      const nor: number[] = [];
      const index: number[] = [];
      for (let j = 0; j <= nj; j++) {
        for (let i = 0; i <= ni; i++) {
          const x = ax + Math.min(w, i * step);
          const z = az + Math.min(d, j * step);
          hole.normal(x, z, n);
          pos.push(x, hole.height(x, z), z);
          nor.push(n.x, n.y, n.z);
          if (i < ni && j < nj) {
            const a = j * row + i;
            index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
          }
        }
      }
      // Faldón: tapa la rendija entre una pieza fina y una gruesa.
      const rim = [
        ...Array.from({ length: ni + 1 }, (_, i) => i), ...Array.from({ length: nj }, (_, j) => (j + 1) * row + ni),
        ...Array.from({ length: ni }, (_, i) => nj * row + ni - 1 - i), ...Array.from({ length: nj }, (_, j) => (nj - 1 - j) * row),
      ];
      const first = pos.length / 3;
      for (const k of rim) {
        pos.push(pos[k * 3], pos[k * 3 + 1] - 0.4, pos[k * 3 + 2]);
        nor.push(nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]);
      }
      for (let k = 0; k < rim.length - 1; k++) index.push(rim[k], rim[k + 1], first + k, rim[k + 1], first + k + 1, first + k);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setIndex(index);
      const over = hole.pin.x > ax - CUP_R && hole.pin.x < ax + w + CUP_R && hole.pin.z > az - CUP_R && hole.pin.z < az + d + CUP_R;
      const m = new THREE.Mesh(g, over ? pierced : plain);
      m.receiveShadow = true;
      group.add(m);
    }
  }
  // Altura del suelo que se ve: los triángulos no pasan justo por la curva de la física, y sin esto la pelota se hundía o flotaba.
  const ground = (x: number, z: number): number => {
    const ti = clamp(Math.floor((x - hole.x0) / TILE), 0, cx - 1);
    const tj = clamp(Math.floor((z - hole.z0) / TILE), 0, cz - 1);
    const step = steps[tj * cx + ti] || 1;
    const [ax, az] = [hole.x0 + ti * TILE, hole.z0 + tj * TILE];
    const cell = (v: number, size: number): [number, number, number] => {
      const lo = clamp(Math.floor(v / step) * step, 0, Math.max(0, size - 1));
      const hi = Math.min(size, lo + step);
      return [lo, hi, clamp((v - lo) / (hi - lo || 1), 0, 1)];
    };
    const [x0, x1, u] = cell(x - ax, Math.min(TILE, hole.nx - 1 - ti * TILE));
    const [z0, z1, v] = cell(z - az, Math.min(TILE, hole.nz - 1 - tj * TILE));
    const [b, c] = [hole.height(ax + x1, az + z0), hole.height(ax + x0, az + z1)];
    if (u + v <= 1) {
      const a = hole.height(ax + x0, az + z0);
      return a + (b - a) * u + (c - a) * v;
    }
    const e = hole.height(ax + x1, az + z1);
    return e + (c - e) * (1 - u) + (b - e) * (1 - v);
  };
  return { group, ground };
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
  vec3 c = mix(vec3(0.46, 0.92, 0.86), vec3(0.0, 0.42, 0.64), smoothstep(0.0, 46.0, d));
  c += 0.035 * step(1.36, n) * (1.0 - smoothstep(60.0, 220.0, length(vW - cameraPosition)));
  float wave = d - 2.6 - 1.6 * sin(uTime * 0.7 + n * 1.4);
  float foam = 1.0 - smoothstep(0.25, 0.7, abs(wave));
  foam = max(foam, (1.0 - smoothstep(0.0, 1.1, d)) * 0.8);
  diffuseColor.rgb = mix(c, vec3(1.0), foam * 0.95);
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
  diffuseColor.rgb = mix(vec3(0.3, 0.8, 0.82), vec3(0.97), smoothstep(0.66, 0.74, n));`,
      );
  };
  const m = new THREE.Mesh(g, mat);
  m.userData.inkSolid = true;
  return m;
}

function palms(hole: Hole): THREE.Object3D[] {
  if (!hole.trees.length) return [];
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.28, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0xb98c62 }), hole.trees.length);
  // La copa que se le cruza a la cámara se deshace: no tapa la pelota.
  const leaves = new THREE.MeshLambertMaterial({ color: 0x86c483, flatShading: true });
  leaves.userData.lodCut = [7, 1e6];
  leaves.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  if (smoothstep(5.0, 9.0, length(vViewPosition)) < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) + 0.01) discard;`);
  };
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), leaves, hole.trees.length);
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

// Caída del green: líneas suaves cada metro, tibias donde hay pendiente, y pocas cuentas que bajan despacio. Solo se ve alrededor del
// recorrido entre la pelota y la bandera: lo que importa para ese putt. En celular, la mitad.
function slopeGrid(hole: Hole, time: { value: number }): { group: THREE.Group; aim(x: number, z: number): void } {
  const low = quality.level === 'low';
  const line: number[] = [];
  const steepness: number[] = [];
  const from: number[] = [];
  const to: number[] = [];
  const pace: number[] = [];
  const R = 30;
  const every = low ? 2 : 1;
  const [cx, cz] = [Math.round(hole.pin.x), Math.round(hole.pin.z)];
  const at = (x: number, z: number): number => hole.height(x, z) + 0.02;
  for (let i = -R; i <= R; i++) {
    for (let j = -R; j <= R; j++) {
      const [x, z] = [cx + i, cz + j];
      if (hole.field('green', x, z) > -0.2) continue;
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        if ((dx ? j : i) % every || hole.field('green', x + dx, z + dz) > -0.2) continue;
        const [ya, yb] = [at(x, z), at(x + dx, z + dz)];
        const drop = ya - yb;
        const k = smooth(0.005, 0.034, Math.abs(drop));
        line.push(x, ya, z, x + dx, yb, z + dz);
        steepness.push(k, k);
        if (Math.abs(drop) < 0.008 || (i + j) % (2 * every)) continue;
        const [a, b] = [[x, ya, z], [x + dx, yb, z + dz]];
        from.push(...(drop > 0 ? a : b));
        to.push(...(drop > 0 ? b : a));
        pace.push(0.12 + Math.abs(drop) * 9);
      }
    }
  }
  // Se desvanece al alejarse del recorrido.
  const near = `uniform vec2 uBall, uPin; float nearLine(vec2 p) { vec2 d = uPin - uBall; float t = clamp(dot(p - uBall, d) / max(dot(d, d), 0.01), 0.0, 1.0);
    return 1.0 - smoothstep(${low ? '1.6, 4.5' : '2.5, 8.0'}, distance(p, uBall + d * t)); }`;
  const u = { uTime: time, uPx: px, uBall: { value: new THREE.Vector2() }, uPin: { value: new THREE.Vector2(hole.pin.x, hole.pin.z) } };
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
  lines.setAttribute('aSteep', new THREE.Float32BufferAttribute(steepness, 1));
  const lineMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: u,
    vertexShader: `attribute float aSteep; varying float vS, vA; varying vec2 vP; ${near} void main() { vS = aSteep; vP = position.xz; vA = nearLine(position.xz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec2 uPin; varying vec2 vP; varying float vS, vA; void main() { if (distance(vP, uPin) < 0.2) discard; gl_FragColor = vec4(mix(vec3(0.95, 0.97, 0.9), vec3(0.85, 0.4, 0.2), vS), vA * mix(${low ? '0.28, 0.6' : '0.4, 0.85'}, vS)); }`,
  });
  const beads = new THREE.BufferGeometry();
  beads.setAttribute('position', new THREE.Float32BufferAttribute(from, 3));
  beads.setAttribute('aTo', new THREE.Float32BufferAttribute(to, 3));
  beads.setAttribute('aPace', new THREE.Float32BufferAttribute(pace, 1));
  const beadMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: u,
    vertexShader: `attribute vec3 aTo; attribute float aPace; uniform float uTime, uPx; varying float vA; ${near}
      void main() { float u = fract(uTime * aPace + position.x * 0.37 + position.z * 0.61); vec4 p = modelViewMatrix * vec4(mix(position, aTo, u) + vec3(0.0, 0.02, 0.0), 1.0);
      vA = smoothstep(0.0, 0.25, u) * (1.0 - smoothstep(0.75, 1.0, u)) * nearLine(position.xz) * ${low ? '0.6' : '0.85'};
      gl_Position = projectionMatrix * p; gl_PointSize = clamp(${low ? '24.0' : '34.0'} / -p.z, 2.0, ${low ? '5.0' : '6.5'}) * uPx; }`,
    fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(d > 0.33 ? vec3(0.32, 0.2, 0.13) : vec3(1.0, 0.98, 0.9), vA); }',
  });
  const group = new THREE.Group();
  const points = new THREE.Points(beads, beadMat);
  points.frustumCulled = false;
  group.add(new THREE.LineSegments(lines, lineMat), points);
  group.visible = false;
  return { group, aim: (x, z) => void u.uBall.value.set(x, z) };
}

function flag(hole: Hole, time: { value: number }, y: number) {
  const root = new THREE.Group();
  root.position.set(hole.pin.x, y, hole.pin.z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.4 + CUP_DEPTH, 8).translate(0, 1.2 - CUP_DEPTH / 2, 0), new THREE.MeshLambertMaterial({ color: 0xf5f2ec }));
  const breeze = { value: 0.3 };
  const clothMat = new THREE.MeshLambertMaterial({ color: 0xf07a62, side: THREE.DoubleSide });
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
  cup.position.set(hole.pin.x + n.x * 0.012, y + n.y * 0.012, hole.pin.z + n.z * 0.012);
  cup.quaternion.copy(face);
  // Hueco: tierra arriba, tubo blanco adentro y fondo oscuro. Un lado recibe el sol y el otro queda en sombra.
  const wall = new THREE.CylinderGeometry(CUP_R + 0.003, CUP_R + 0.003, CUP_DEPTH, 48, 13, true).translate(0, -CUP_DEPTH / 2, 0).rotateX(Math.PI / 2);
  const at = wall.attributes.position;
  const tint = new Float32Array(at.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    const deep = -at.getZ(i) / CUP_DEPTH;
    const sun = 0.5 + 0.5 * ((at.getX(i) * 0.83 + at.getY(i) * 0.55) / CUP_R); // el sol viene del otro lado: pega en la pared de enfrente
    c.set(deep < 0.14 ? 0x6b5a45 : 0xf4f1ea).multiplyScalar((0.42 + 0.58 * sun * smooth(0.75, 0.1, deep)) * (1 - 0.72 * deep));
    c.toArray(tint, i * 3);
  }
  wall.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  const rim = new THREE.MeshBasicMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  cup.add(
    new THREE.Mesh(wall, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })),
    new THREE.Mesh(new THREE.CircleGeometry(CUP_R + 0.003, 48).translate(0, 0, -CUP_DEPTH), new THREE.MeshBasicMaterial({ color: 0x1d2021 })),
    new THREE.Mesh(new THREE.RingGeometry(CUP_R - 0.003, CUP_R + 0.013, 48), rim),
  );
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
  const land = terrain(hole, tex);
  group.add(land.group);
  step(0.8);
  await nextPaint();
  group.add(sea(hole, tex.a, time));
  const river = stream(hole, time);
  if (river) group.add(river);
  group.add(...palms(hole));
  // El volcán, lejos y solo de fondo: esta Pista es toda de playa.
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(46, 330, 260, 11, 1, true), new THREE.MeshLambertMaterial({ color: 0x8fb4cf, flatShading: true }));
  cone.position.set(hole.pin.x + 190, 118, hole.pin.z - 760);
  group.add(cone);
  const f = flag(hole, time, land.ground(hole.pin.x, hole.pin.z));
  group.add(f.root, f.cup);
  const grid = slopeGrid(hole, time);
  group.add(grid.group);
  step(0.95);
  return {
    group,
    ground: land.ground,
    setGrid(ball) {
      grid.group.visible = ball !== null;
      if (ball) grid.aim(ball.x, ball.z);
    },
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

// Cielo azul de verano, claro en el horizonte, con nubes altas y blancas. Uno solo para toda la Ronda: sigue a la cámara.
export function createSky(): THREE.Mesh {
  const c = document.createElement('canvas');
  [c.width, c.height] = [1024, 512];
  const g = c.getContext('2d')!;
  const air = g.createLinearGradient(0, 0, 0, 270);
  for (const [at, color] of [[0, '#2b86d6'], [0.5, '#55b1ec'], [0.82, '#a6def5'], [1, '#e2f8f7']] as const) air.addColorStop(at, color);
  g.fillStyle = air;
  g.fillRect(0, 0, 1024, 512);
  const rnd = random(5);
  for (let i = 0; i < 24; i++) {
    const [x, y, w] = [rnd() * 1024, 176 + rnd() * 58, 17 + rnd() * 26];
    const puffs = Array.from({ length: 9 }, (_, j) => ({ u: j / 8 - 0.5, k: 0.8 + rnd() * 0.4 }));
    for (const [color, dy] of [['rgba(176,214,238,.9)', 4], ['rgba(255,255,255,.97)', 0]] as const) {
      g.fillStyle = color;
      for (const wrap of [0, x > 512 ? -1024 : 1024]) {
        for (const { u, k } of puffs) {
          const r = Math.max(2.5, w * (0.34 - 0.75 * u * u) * k);
          g.beginPath();
          g.arc(x + wrap + u * w * 1.9, y + dy - r * 0.35, r, 0, 7);
          g.fill();
        }
      }
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2400, 40, 24), new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -1;
  sky.userData.noInk = true;
  return sky;
}
