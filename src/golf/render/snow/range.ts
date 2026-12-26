// La montaña alrededor del Hoyo: el mismo terreno de la simulación, más grueso cuanto más lejos, con sus lagos y su bosque. Así el campo está en un lugar.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { random, REACH } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import type { Kit } from '../beach/kit';
import { DRIFT, STONE, VARYING_W } from '../beach/ground';
import { shared } from '../beach/kit';

const low = quality.level === 'low';

// Líneas de la grilla: cada 4 m contra el borde del Hoyo, para que las piezas calcen, y cada vez más separadas hacia afuera.
function rows(from: number, size: number): { at: number[]; first: number; last: number } {
  const out: number[] = [];
  for (let d = 0, step = 4; d < REACH; step = Math.min(low ? 46 : 26, step * 1.16)) out.push((d += step));
  const inner = Array.from({ length: Math.ceil(size / 4) }, (_, i) => from + i * 4);
  return { at: [...out.map((d) => from - d).reverse(), ...inner, from + size, ...out.map((d) => from + size + d)], first: out.length, last: out.length + inner.length };
}

export function range(hole: Hole, kit: Kit & { roca: THREE.Texture }): THREE.Mesh {
  const [X, Z] = [rows(hole.x0, hole.nx - 1), rows(hole.z0, hole.nz - 1)];
  const [w, d] = [X.at.length, Z.at.length];
  const y = new Float32Array(w * d);
  const ice = new Float32Array(w * d);
  for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) {
    const [x, z] = [X.at[i], Z.at[j]];
    y[j * w + i] = hole.far(x, z);
    ice[j * w + i] = hole.icy(x, z);
  }
  const [pos, nor, cold, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  const n = new THREE.Vector3();
  for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i;
    const [i0, i1, j0, j1] = [Math.max(0, i - 1), Math.min(w - 1, i + 1), Math.max(0, j - 1), Math.min(d - 1, j + 1)];
    n.set(-(y[j * w + i1] - y[j * w + i0]) / (X.at[i1] - X.at[i0]), 1, -(y[j1 * w + i] - y[j0 * w + i]) / (Z.at[j1] - Z.at[j0])).normalize();
    pos.push(X.at[i], y[k], Z.at[j]);
    nor.push(n.x, n.y, n.z);
    cold.push(ice[k]);
    if (i === w - 1 || j === d - 1 || (i >= X.first && i < X.last && j >= Z.first && j < Z.last)) continue;
    index.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('cold', new THREE.Float32BufferAttribute(cold, 1));
  g.setIndex(index);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.userData.inkNormal = new THREE.MeshNormalMaterial({ transparent: true, opacity: 0, blending: THREE.NoBlending });
  mat.customProgramCacheKey = () => 'golf-range';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uRock: { value: kit.roca }, uFoam: { value: kit.foam }, c_rough: { value: new THREE.Color(kit.palette.rough) } });
    VARYING_W(sh);
    sh.vertexShader = 'attribute float cold; varying float vCold; varying vec3 vUp;\n' + sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvUp = objectNormal; vCold = cold;');
    sh.fragmentShader = 'varying vec3 vW, vUp; varying float vCold; uniform sampler2D uRock, uFoam; uniform vec3 c_rough;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { vec2 P = vec2(vW.x, -vW.z);
  float n = texture2D(uFoam, P * 0.019).b;
  float n2 = texture2D(uFoam, P.yx * 0.0061 + 0.3).b;
  ${DRIFT};
  ${STONE}
  float rim = vCold + (n - 0.5) * 2.0;
  if (rim < 1.0) {
    vec3 ice = mix(vec3(0.66, 0.96, 1.0), vec3(0.20, 0.64, 0.88), smoothstep(0.0, 9.0, -rim + (n2 - 0.5) * 7.0));
    ice = mix(ice, vec3(0.42, 0.84, 0.97), smoothstep(0.30, 0.62, texture2D(uFoam, P * 0.031 + 0.2).g) * 0.55);
    ice = mix(ice, vec3(0.90, 0.98, 1.0), smoothstep(0.52, 0.64, texture2D(uFoam, P * 0.017 + n * 0.05).g) * 0.85);
    ice = mix(ice, c_rough, smoothstep(0.62, 0.70, n2 * 0.55 + n * 0.45) * 0.85);
    c = mix(c, ice, 1.0 - smoothstep(-0.6, 0.6, rim));
  }
  diffuseColor.rgb = c; }`);
  };
  const m = new THREE.Mesh(g, mat);
  m.name = 'montaña';
  return m;
}

// Pinos de lejos: tres conos de pocas caras. Solo en laderas donde se agarran, en manchones, y nunca en lo alto.
let cone: THREE.BufferGeometry | null = null;
function farPine(): THREE.BufferGeometry {
  if (cone) return cone;
  const [pos, col]: [number[], number[]] = [[], []];
  const c = new THREE.Color();
  const tri = (p: number[][], hex: number, k: number): void => {
    pos.push(...p.flat());
    c.set(hex).multiplyScalar(k);
    for (let i = 0; i < 3; i++) col.push(c.r, c.g, c.b);
  };
  for (const [y0, y1, r] of [[0.06, 0.52, 1], [0.34, 0.78, 0.72], [0.62, 1, 0.44]]) {
    for (let i = 0; i < 6; i++) {
      const at = (k: number, y: number, s: number): number[] => [Math.cos((-k / 6) * 6.2832) * r * s, y, Math.sin((-k / 6) * 6.2832) * r * s];
      const mid = y0 + (y1 - y0) * 0.45;
      tri([[0, y1, 0], at(i, mid, 0.58), at(i + 1, mid, 0.58)], 0xf0f5ff, 1);
      tri([at(i, mid, 0.58), at(i, y0, 1), at(i + 1, y0, 1)], 0x2f8c86, i % 2 ? 1.05 : 0.85);
      tri([at(i, mid, 0.58), at(i + 1, y0, 1), at(i + 1, mid, 0.58)], 0x2f8c86, i % 2 ? 0.98 : 0.8);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return (cone = shared(g));
}
let bark: THREE.MeshLambertMaterial | null = null;
export function forest(hole: Hole, seed: number, top: number, dense = 1): THREE.InstancedMesh {
  const r = random(seed);
  const spots: [number, number, number, number][] = [];
  const many = Math.round((low ? 260 : 820) * dense);
  const [cx, cz, w, d] = [hole.x0 + hole.nx / 2, hole.z0 + hole.nz / 2, hole.nx / 2, hole.nz / 2];
  for (let tries = 0; spots.length < many && tries < many * 14; ) {
    // Un manchón: varios pinos juntos
    const [x0, z0] = [cx + (r() * 2 - 1) * (w + 260), cz + (r() * 2 - 1) * (d + 260)];
    const size = 9 + r() * 20;
    for (let k = 0; k < 5 + size * 0.5; k++, tries++) {
      const [a, q] = [r() * 6.283, Math.sqrt(r()) * size];
      const [x, z] = [x0 + Math.cos(a) * q, z0 + Math.sin(a) * q];
      if (hole.field('land', x, z) < 4 && x > hole.x0 && x < hole.x0 + hole.nx && z > hole.z0 && z < hole.z0 + hole.nz) continue;
      const y = hole.far(x, z);
      if (y > top || y < -2 || hole.icy(x, z) < 4) continue;
      if (Math.hypot(hole.far(x + 3, z) - y, hole.far(x, z + 3) - y) > 2.6) continue;
      spots.push([x, y, z, 7 + r() * 6]);
    }
  }
  bark ??= shared(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const m = new THREE.InstancedMesh(farPine(), bark, Math.max(1, spots.length));
  m.count = spots.length;
  const [o, c] = [new THREE.Object3D(), new THREE.Color()];
  spots.forEach(([x, y, z, h], i) => {
    o.position.set(x, y - 0.5, z);
    o.rotation.y = r() * 6.283;
    o.scale.set(h * 0.27, h, h * 0.27);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    m.setColorAt(i, c.setScalar(0.88 + 0.2 * r()));
  });
  m.name = 'bosque';
  m.userData.noInk = true;
  m.computeBoundingSphere();
  return m;
}
