// El fondo del cañón: el río que serpentea entre las mesetas y las orillas de arena rosada, en la sombra violeta de las paredes.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { random, smooth } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import { VARYING_W } from '../beach/ground';
import { air } from '../beach/kit';
import type { Kit } from '../beach/kit';
import { ribbon } from '../beach/water';
import type { Butte } from './cliffs';
import { hour } from './light';

export type River = { x: number; z: number; r: number }[];
// Por dónde pasa: baja de lejos hacia la salida buscando el camino más despejado, así rodea las mesetas en vez de pasarles por abajo.
// Donde se aprietan, se angosta. `clear`: m libres alrededor de cada punto.
const CELL = 8;
const STEP = 12;
export function riverPath(hole: Hole, clear: (x: number, z: number) => number, through?: readonly [x: number, y: number, z: number]): River { // `through`: por donde tiene que pasar sí o sí (el pie de una cascada)
  const r = random(hole.def.seed + 5);
  const [cx, cz] = [hole.x0 + hole.nx / 2, hole.z0 + hole.nz / 2];
  const [a, b] = [r() * 6.28, r() * 6.28];
  const [W, H] = [71, 172];
  const X = (i: number): number => cx + (i - (W - 1) / 2) * CELL;
  const Z = (j: number): number => cz + 760 - j * STEP;
  const cost = new Float32Array(W * H).fill(1e9);
  const back = new Int16Array(W * H);
  for (let j = 0; j < H; j++) {
    const z = Z(j);
    const aim = cx + Math.sin(z * 0.011 + a) * 60 + Math.sin(z * 0.023 + b) * 26; // el serpenteo que haría en el llano
    const pull = through ? Math.exp(-(((z - through[2]) / 16) ** 2)) : 0;
    for (let i = 0; i < W; i++) {
      const tight = Math.max(0, 38 - clear(X(i), z)) * (1 - pull);
      const here = tight * tight * 0.6 + tight * 4 + ((X(i) - aim) / 40) ** 2 + (through ? pull * (X(i) - through[0]) ** 2 : 0);
      if (!j) cost[i] = here;
      else for (let k = Math.max(0, i - 4); k <= Math.min(W - 1, i + 4); k++) {
        const c = cost[(j - 1) * W + k] + here + (i - k) ** 2 * 2.2;
        if (c < cost[j * W + i]) [cost[j * W + i], back[j * W + i]] = [c, k];
      }
    }
  }
  let i = 0;
  for (let k = 1; k < W; k++) if (cost[(H - 1) * W + k] < cost[(H - 1) * W + i]) i = k;
  const xs: number[] = [];
  for (let j = H - 1; j >= 0; i = back[j * W + i], j--) xs[j] = X(i);
  // Curvas suaves
  for (let pass = 0; pass < 5; pass++) for (let j = 1, was = xs[0]; j < H - 1; j++) {
    const now = xs[j];
    xs[j] = (was + 2 * now + xs[j + 1]) / 4;
    was = now;
  }
  return xs.map((x, j) => ({ x, z: Z(j), r: Math.max(5.5, Math.min(13 + 3 * Math.sin(Z(j) * 0.02 + b), clear(x, Z(j)) - 20)) }));
}

export function riverBank(river: River, x: number, z: number): number { // m hasta la orilla
  let best = 200;
  for (let i = 1; i < river.length; i++) {
    const [a, b] = [river[i - 1], river[i]];
    if (Math.min(Math.abs(a.z - z), Math.abs(b.z - z)) > 200) continue;
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(a.x + dx * t - x, a.z + dz * t - z) - a.r - (b.r - a.r) * t);
  }
  return best;
}

export function canyonFloor(hole: Hole, kit: Kit, roca: THREE.Texture, dusk: number, river: River, mesas: readonly Butte[]): { group: THREE.Group; height(x: number, z: number): number } {
  const low = quality.level === 'low';
  const group = new THREE.Group();
  const [cx, cz] = [hole.x0 + hole.nx / 2, hole.z0 + hole.nz / 2];
  const height = (x: number, z: number, d = riverBank(river, x, z)): number =>
    -1.4 + 2.6 * smooth(-4, 16, d) + 2.4 * smooth(10, 90, d) + (1.5 * Math.sin(x * 0.045) * Math.sin(z * 0.038 + 1) + 0.7 * Math.sin(x * 0.11 + 2) * Math.sin(z * 0.09)) * smooth(8, 40, d);
  // Al pie de cada pared se junta la sombra
  const foot = (x: number, z: number): number => {
    let d = hole.field('land', x, z);
    for (const b of mesas) {
      const [c, s] = [Math.cos(b.turn ?? 0), Math.sin(b.turn ?? 0)];
      const [u, v] = [((x - b.x) * c + (z - b.z) * s) / (b.long ?? 1), -(x - b.x) * s + (z - b.z) * c];
      d = Math.min(d, Math.hypot(u, v) - b.r * 1.12 - 3);
    }
    return Math.exp(-Math.max(0, d - 9) / 12);
  };
  const n = low ? 70 : 150;
  const g = new THREE.PlaneGeometry(1500, 2000, n, Math.round(n * 1.33)).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const shore = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i) + cx, p.getZ(i) + cz];
    const d = riverBank(river, x, z);
    shore[i * 2] = d;
    shore[i * 2 + 1] = foot(x, z);
    p.setXYZ(i, x, height(x, z, d), z);
  }
  g.setAttribute('shore', new THREE.BufferAttribute(shore, 2));
  g.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.customProgramCacheKey = () => 'golf-canyon-floor';
  mat.userData.inkNormal = new THREE.MeshNormalMaterial({ transparent: true, opacity: 0, blending: THREE.NoBlending });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uRock: { value: roca }, uGrass: { value: kit.grass } });
    VARYING_W(sh);
    sh.vertexShader = 'attribute vec2 shore; varying vec2 vShore;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvShore = shore;');
    sh.fragmentShader = 'varying vec3 vW; varying vec2 vShore; uniform sampler2D uRock, uGrass;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  float n = texture2D(uRock, vW.xz * 0.009).b, n2 = texture2D(uRock, vW.zx * 0.031 + 0.4).b;
  float d = vShore.x + (n - 0.5) * 22.0 + (n2 - 0.5) * 9.0;
  vec3 sand = mix(vec3(0.50, 0.21, 0.24), vec3(0.33, 0.13, 0.25), smoothstep(0.30, 0.70, n));
  float wind = sin((vW.x * 0.35 + vW.z) * 0.42 + n * 26.0); // ondas de arena
  sand *= 1.0 + 0.10 * smoothstep(0.2, 0.9, wind);
  vec3 leaf = mix(vec3(0.10, 0.27, 0.20), vec3(0.24, 0.37, 0.15), smoothstep(0.35, 0.65, n2)) * (0.62 + 0.8 * texture2D(uGrass, vW.xz * 0.05).g);
  float green = smoothstep(4.0, 6.0, d) * (1.0 - smoothstep(24.0, 28.0, d));
  green = max(green, smoothstep(0.55, 0.60, n2 * 0.40 + n * 0.60) * 0.72);
  vec3 c = mix(sand, leaf, green);
  c = mix(c, vec3(0.72, 0.40, 0.34), smoothstep(5.0, 3.6, d)); // orilla clara
  c = mix(c, vec3(0.16, 0.06, 0.20), 0.72 * vShore.y);
  c *= mix(0.80, 1.12, texture2D(uRock, vW.xz * 0.04).r);
  diffuseColor.rgb = c;`);
  };
  const land = new THREE.Mesh(g, mat);
  land.name = 'fondo';
  group.add(land);

  const water = new THREE.ShaderMaterial({
    uniforms: { uTime: air.time, uFoam: { value: kit.foam }, uSky: { value: hour('low', dusk) }, uGold: { value: hour('horizon', dusk) }, uDusk: { value: dusk } },
    vertexShader: 'attribute float half_; varying vec3 vF; varying vec3 vW; void main() { vF = vec3(uv, half_); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vF, vW; uniform float uTime, uDusk; uniform sampler2D uFoam; uniform vec3 uSky, uGold;
void main() {
  float s = vF.y - uTime * 2.4;
  float a = texture2D(uFoam, vec2(vF.x * 0.030, s * 0.012)).b, b = texture2D(uFoam, vec2(vF.x * 0.07, s * 0.026) + 0.4).b, lace = texture2D(uFoam, vec2(vF.x * 0.05, s * 0.05)).r;
  float side = vF.z - abs(vF.x);
  vec3 c = mix(vec3(0.05, 0.42, 0.52), vec3(0.16, 0.66, 0.66), a);
  c = mix(c, vec3(0.42, 0.86, 0.78), 1.0 - smoothstep(0.5, 4.5, side + (b - 0.5) * 3.0));
  vec3 V = normalize(cameraPosition - vW);
  float graze = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.0);
  c = mix(c, mix(uSky, uGold, b), graze * 0.5); // el cielo del atardecer en el agua
  float glint = smoothstep(0.60, 0.64, texture2D(uFoam, vec2(vF.x * 0.16, s * 0.018)).b * 0.6 + b * 0.4);
  c = mix(c, uGold, glint * 0.45);
  float foam = max(smoothstep(0.66, 0.70, a * 0.5 + b * 0.5 + 0.1 * lace) * 0.35, (1.0 - smoothstep(0.0, 1.1 + a, side)) * smoothstep(0.10, 0.45, lace + 0.25));
  gl_FragColor = vec4(mix(c, vec3(1.0, 0.93, 0.88), foam * 0.85) * mix(1.0, 0.62, uDusk * uDusk), 1.0);
  #include <colorspace_fragment>
}`,
  });
  const m = new THREE.Mesh(ribbon(river.map((q) => ({ ...q, y: 0.15, r: q.r + 3 }))), water);
  m.name = 'rio';
  m.userData.inkSolid = true;
  group.add(m);
  return { group, height };
}
