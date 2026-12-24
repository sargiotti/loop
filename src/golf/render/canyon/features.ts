// Las piezas propias del cañón que se arman por código: chimeneas de piedra, viaducto con el trencito, cascada, teleférico, banderines y barcas.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { quality } from '../../../render/quality';
import { random } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import { VARYING_W } from '../beach/ground';
import { air, MOVE, reduced } from '../beach/kit';
import type { Kit } from '../beach/kit';
import { flowMaterial, ribbon } from '../beach/water';
import { batterOf, emptyWall, rim, rockMaterial, wallMesh } from './cliffs';
import type { Butte } from './cliffs';
import type { River } from './floor';
import { hang, rope } from './lanterns';
import type { Lamp, Point } from './lanterns';

const low = quality.level === 'low';
export interface Feature { group: THREE.Group; update?(t: number): void }

// Las piezas esculpidas traen pintadas las ventanas y los faroles: acá se encienden, más cuanto más de noche es.
export function lit(solid: THREE.MeshLambertMaterial, power: number, tinted: boolean): THREE.MeshLambertMaterial {
  const mat = solid.clone();
  mat.userData = {};
  mat.vertexColors = tinted;
  mat.customProgramCacheKey = () => 'golf-canyon-lit';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLit = { value: power };
    sh.fragmentShader = 'uniform float uLit;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  { vec3 k = diffuseColor.rgb; float warm = smoothstep(0.40, 0.62, k.r) * (1.0 - smoothstep(0.045, 0.075, abs(k.b / max(k.r, 0.01) - 0.162))) * smoothstep(0.42, 0.52, k.g / max(k.r, 0.01));
    totalEmissiveRadiance += vec3(1.0, 0.58, 0.20) * warm * uLit; }`);
  };
  return mat;
}

// Chimeneas: columnas de piedra con sombrero. Chocan (`blocks` en sim/canon.ts).
export function hoodoos(hole: Hole, roca: THREE.Texture, dusk: number): THREE.Mesh | null {
  if (!hole.blocks.length) return null;
  const w = emptyWall();
  const r = random(hole.def.seed + 71);
  const SHAPE = [[-0.05, 1.5], [0.07, 1.22], [0.09, 1.04], [0.24, 0.98], [0.26, 0.86], [0.42, 0.94], [0.44, 0.8], [0.6, 0.76], [0.7, 0.66], [0.73, 0.62], [0.76, 1.04], [0.79, 1.18], [0.88, 1.2], [0.94, 1.02], [0.99, 0.72]] as const;
  for (const b of hole.blocks) {
    const n = low ? 11 : 16;
    const [first, high] = [w.pos.length / 3, b.top - b.base];
    const facet = Float32Array.from({ length: n }, () => 0.9 + r() * 0.2);
    const [p1, lean] = [r() * 6.28, (r() - 0.5) * 0.5];
    for (const [k, [t, q]] of SHAPE.entries()) {
      for (let i = 0; i < n; i++) {
        const a = -(i / n) * Math.PI * 2;
        const d = b.r * q * facet[(i + (k >> 2)) % n] * (1 + 0.08 * Math.sin(a * 2 + p1 + t * 3));
        w.pos.push(b.x + Math.cos(a) * d + lean * t, b.base + t * high + (k > 9 ? 0.25 * Math.sin(a * 3 + p1) : 0), b.z + Math.sin(a) * d);
        w.low.push(50);
        if (k) w.index.push(first + (k - 1) * n + i, first + k * n + i, first + (k - 1) * n + ((i + 1) % n), first + (k - 1) * n + ((i + 1) % n), first + k * n + i, first + k * n + ((i + 1) % n));
      }
    }
    w.pos.push(b.x + lean, b.top + 0.1, b.z);
    w.low.push(50);
    const top = first + SHAPE.length * n;
    for (let i = 0; i < n; i++) w.index.push(top - n + i, top, top - n + ((i + 1) % n));
  }
  const m = wallMesh(w, rockMaterial(roca, dusk, true, 0.075), 'chimeneas');
  m.castShadow = m.receiveShadow = true;
  return m;
}

function masonry(along: THREE.Vector2): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.customProgramCacheKey = () => 'golf-masonry';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uAlong = { value: along };
    VARYING_W(sh);
    sh.fragmentShader = 'varying vec3 vW; uniform vec2 uAlong;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { vec3 g = normalize(cross(dFdx(vW), dFdy(vW))); vec2 side = vec2(-uAlong.y, uAlong.x);
    float u = abs(dot(g.xz, uAlong)) > 0.6 ? dot(vW.xz, side) : dot(vW.xz, uAlong);
    vec2 q = vec2(u / 1.9, (abs(g.y) > 0.75 ? dot(vW.xz, side) : vW.y) / 0.95); q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 id = floor(q), f = fract(q), w = fwidth(q) * 1.2 + vec2(0.030, 0.055);
    float h = fract(sin(dot(id, vec2(12.99, 78.23))) * 43758.5), near = 1.0 - smoothstep(0.25, 0.7, max(w.x, w.y));
    float joint = 1.0 - smoothstep(0.0, w.x, min(f.x, 1.0 - f.x)) * smoothstep(0.0, w.y, min(f.y, 1.0 - f.y));
    vec3 c = mix(vec3(0.72, 0.36, 0.20), vec3(0.90, 0.56, 0.34), h); c = mix(c, vec3(0.60, 0.25, 0.18), step(0.86, h) * near);
    c = mix(c, vec3(0.30, 0.11, 0.15), joint * near * 0.8);
    diffuseColor.rgb = mix(c, vec3(0.24, 0.09, 0.24), 0.62 * (1.0 - smoothstep(-2.0, 17.0, vW.y))); }`);
  };
  return mat;
}
// Un tramo con su arco: pared de `wide` x `high` con un hueco redondo arriba.
function arch(wide: number, foot: number, high: number, pier: number, deep: number): THREE.BufferGeometry {
  const s = new THREE.Shape([new THREE.Vector2(-wide / 2, foot), new THREE.Vector2(wide / 2, foot), new THREE.Vector2(wide / 2, high), new THREE.Vector2(-wide / 2, high)]);
  const q = wide / 2 - pier / 2;
  const h = new THREE.Path();
  h.moveTo(-q, foot + 0.02).lineTo(-q, high - 1.7 - q);
  h.absarc(0, high - 1.7 - q, q, Math.PI, 0, true);
  h.lineTo(q, foot + 0.02).closePath();
  s.holes.push(h);
  return new THREE.ExtrudeGeometry(s, { depth: deep, bevelEnabled: false, curveSegments: low ? 7 : 12 }).translate(0, 0, -deep / 2);
}

// Viaducto de piedra de una meseta a otra, y un trencito a vapor que pasa cada tanto.
export function railway(a: Butte, b: Butte, high: number, pieces: Map<string, THREE.BufferGeometry>, solid: THREE.Material): Feature & { lamps: Lamp[] } {
  const group = new THREE.Group();
  const turn = Math.atan2(-(b.z - a.z), b.x - a.x);
  const dir = new THREE.Vector2(b.x - a.x, b.z - a.z).normalize();
  const edge = (q: Butte, s: number): number => rim(q, dir.x * s, dir.y * s) + batterOf(q, high) + 2.4; // m desde el centro hasta la boca del túnel
  const [ea, eb] = [edge(a, 1), edge(b, -1)];
  const from = new THREE.Vector3(a.x + dir.x * ea, 0, a.z + dir.y * ea);
  const long = Math.hypot(b.x - a.x, b.z - a.z) - ea - eb;
  const line = new THREE.Group();
  line.position.copy(from);
  line.rotation.y = turn;
  group.add(line);
  const n = Math.max(3, Math.round(long / 17));
  const step = long / n;
  const deck = high - 0.5;
  const stone = masonry(dir);
  const parts = Array.from({ length: n }, (_, i) => arch(step, -4, deck, 3.4, 5).translate((i + 0.5) * step, 0, 0));
  const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  for (const z of [-2.75, 2.75]) parts.push(bar(long, 0.35, 0.75, long / 2, deck - 0.1, z), bar(long, 0.75, 0.42, long / 2, deck + 0.4, z));
  for (let i = 0; i <= n; i++) for (const z of [-2.85, 2.85]) parts.push(bar(1.5, 1.25, 0.8, i * step, deck + 0.55, z));
  // Bocas de túnel
  for (const x of [0, long]) parts.push(arch(9.4, deck - 0.4, deck + 9.2, 2.2, 3.4).rotateY(Math.PI / 2).translate(x, 0, 0));
  const via = new THREE.Mesh(mergeGeometries(parts.map(flat)), stone);
  via.name = 'viaducto';
  via.castShadow = via.receiveShadow = true;
  line.add(via);
  const dark = new THREE.Mesh(mergeGeometries([0, long].map((x) => new THREE.PlaneGeometry(8, 8.6).rotateY(x ? -Math.PI / 2 : Math.PI / 2).translate(x + (x ? 1.2 : -1.2), deck + 4.2, 0))), new THREE.MeshBasicMaterial({ color: 0x1d0f22 }));
  const rails = new THREE.Mesh(mergeGeometries([-0.95, 0.95].map((z) => bar(long + 3, 0.16, 0.13, long / 2, high - 0.1, z))), new THREE.MeshLambertMaterial({ color: 0xc9a8a0 }));
  const ties = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.18, 3), new THREE.MeshLambertMaterial({ color: 0x7a4638 }), Math.round(long / 1.5));
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < ties.count; i++) ties.setMatrixAt(i, m4.setPosition((i + 0.5) * 1.5, high - 0.28, 0));
  ties.computeBoundingSphere();
  rails.userData.noInk = ties.userData.noInk = dark.userData.noInk = true;
  line.add(dark, rails, ties);
  const lamps: Lamp[] = [];
  for (let i = 1; i < n; i++) {
    const z = i % 2 ? 2.85 : -2.85;
    lamps.push({ x: from.x + dir.x * i * step - dir.y * z, y: deck + 2.05, z: from.z + dir.y * i * step + dir.x * z, size: 0.85, tint: 0xffb03c });
  }

  const [SIZE, GAP, SPEED, WAIT] = [1.2, 10.9, 12, 16];
  const cars = ['locomotora', 'vagon', 'vagon', 'vagon'].flatMap((k) => (pieces.has(k) ? [new THREE.Mesh(pieces.get(k)!, solid)] : []));
  for (const c of cars) {
    c.scale.setScalar(SIZE);
    c.castShadow = !low;
    c.name = 'tren';
    line.add(c);
  }
  const PUFF = low ? 9 : 16;
  const LIFE = 4.6; // s
  const smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0xfff1e6, emissive: 0x6a4a5c }), PUFF);
  smoke.frustumCulled = false;
  smoke.userData.noInk = true;
  line.add(smoke);
  const [E, Q, P, S] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3()];
  const cycle = (long + 60) / SPEED + WAIT;
  const head = (t: number): number => (!reduced ? (t % cycle) * SPEED - 12 : long * 0.6);
  return {
    group, lamps,
    update(t) {
      const s = head(t + 9);
      cars.forEach((c, i) => {
        const x = s - i * GAP;
        c.visible = x > -5 && x < long + 5;
        c.position.set(x, high + 0.03 * Math.sin(t * 9 + i * 2) * MOVE, 0);
      });
      for (let i = 0; i < PUFF; i++) {
        const age = !reduced ? (t + (i / PUFF) * LIFE) % LIFE : (i / PUFF) * LIFE;
        const x = head(t + 9 - age) + 3.7 - (reduced ? age * 4 : 0);
        const k = x > 0 && x < long ? 0.42 + age * 0.42 : 0;
        S.setScalar(k * Math.min(1, (LIFE - age) * 0.9));
        smoke.setMatrixAt(i, E.compose(P.set(x + Math.sin(i * 2.4) * 0.3 * age, high + 6.6 + age * 1.9, Math.cos(i * 1.7) * 0.35 * age), Q, S));
      }
      smoke.instanceMatrix.needsUpdate = true;
    },
  };
}

// Dónde cae el agua de una meseta: el borde y el pie, en metros.
export function fallSpot(b: Butte, x: number, z: number): { lip: Point; foot: Point; dx: number; dz: number } {
  const l = Math.hypot(x - b.x, z - b.z);
  const [dx, dz] = [(x - b.x) / l, (z - b.z) / l];
  const e = rim(b, dx, dz);
  const reach = batterOf(b, 0) + 8;
  return { lip: [b.x + dx * (e + 1.2), b.h - 0.1, b.z + dz * (e + 1.2)], foot: [b.x + dx * (e + reach), 0.4, b.z + dz * (e + reach)], dx, dz };
}
export function waterfall(b: Butte, x: number, z: number, wide: number, kit: Kit): Feature {
  const group = new THREE.Group();
  const { lip, foot, dx, dz } = fallSpot(b, x, z);
  const sheet = (r: number, ahead: number, side: number): THREE.Mesh => {
    const pts = [{ x: lip[0] - dx * 14, y: b.h + 0.9, z: lip[2] - dz * 14, r: r * 0.8 }, { x: lip[0] - dx * 4, y: b.h + 0.8, z: lip[2] - dz * 4, r: r * 0.9 }];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      pts.push({ x: lip[0] + (foot[0] - lip[0]) * u + dx * ahead - dz * side, y: lip[1] + 0.7 + (foot[1] - lip[1] - 0.7) * u ** 1.8, z: lip[2] + (foot[2] - lip[2]) * u + dz * ahead + dx * side, r: r * (0.92 + 0.3 * u) });
    }
    const g = ribbon(pts);
    g.setAttribute('sea', new THREE.Float32BufferAttribute(new Float32Array(pts.length * 2).fill(-60), 1));
    const m = new THREE.Mesh(g, flowMaterial(kit, 15, true));
    m.userData.inkSolid = true;
    m.renderOrder = 2;
    m.name = 'cascada';
    return m;
  };
  group.add(sheet(wide, 0, 0), sheet(wide * 0.42, 1.1, wide * 0.3), sheet(wide * 0.3, 0.9, -wide * 0.52));
  // La bruma que levanta al pie
  const n = low ? 16 : 34;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, i) => [foot[0] + Math.cos(i * 2.4) * wide * 1.3 * Math.sqrt(i / n), 1, foot[2] + Math.sin(i * 2.4) * wide * 1.3 * Math.sqrt(i / n)]).flat(), 3));
  const mist = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: air.time, uPx: { value: window.innerHeight * Math.min(2, window.devicePixelRatio) } },
    vertexShader: `uniform float uTime, uPx; varying float vA; void main() { float u = fract(uTime * ${(0.1 * MOVE).toFixed(3)} + position.x * 0.37 + position.z * 0.61); vec4 m = modelViewMatrix * vec4(position + vec3(0.0, u * 13.0, 0.0), 1.0); vA = smoothstep(0.0, 0.2, u) * (1.0 - u) * 0.34; gl_Position = projectionMatrix * m; gl_PointSize = min(260.0, uPx * (5.0 + 8.0 * u) / -m.z); }`,
    fragmentShader: 'varying float vA; void main() { float d = 1.0 - min(1.0, length(gl_PointCoord - 0.5) * 2.0); gl_FragColor = vec4(vec3(1.0, 0.95, 0.92), vA * d * d * (3.0 - 2.0 * d)); }',
  }));
  mist.frustumCulled = false;
  mist.renderOrder = 4;
  mist.userData.noInk = true;
  group.add(mist);
  return { group };
}

// Teleférico: dos cables entre dos mesetas y cabinas encendidas que van y vienen despacio.
export function cableway(a: Point, b: Point, sag: number, cabin: THREE.BufferGeometry, solid: THREE.Material): Feature {
  const group = new THREE.Group();
  const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const [sx, sz] = [(-(b[2] - a[2]) / l) * 2.6, ((b[0] - a[0]) / l) * 2.6];
  const side = (p: Point, k: number): Point => [p[0] + sx * k, p[1], p[2] + sz * k];
  const cables = rope([-1, 1].map((k) => ({ a: side(a, k), b: side(b, k), sag, r: 0.09 })));
  if (cables) group.add(cables);
  const wood = new THREE.MeshLambertMaterial({ color: 0x8a4a3c });
  const turn = Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
  for (const p of [a, b]) {
    const bar = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const tower = new THREE.Mesh(mergeGeometries([bar(0.7, 9.4, 0.7, 0, -4.5, -2), bar(0.7, 9.4, 0.7, 0, -4.5, 2), bar(0.8, 0.7, 7.4, 0, 0.1, 0), bar(0.5, 0.5, 4, 0, -4.6, 0)]), wood);
    tower.position.set(...p);
    tower.rotation.y = turn;
    tower.castShadow = true;
    group.add(tower);
  }
  const MANY = 4;
  const cabins = Array.from({ length: MANY * 2 }, () => {
    const m = new THREE.Mesh(cabin, solid);
    m.name = 'cabina';
    group.add(m);
    return m;
  });
  return {
    group,
    update(t) {
      cabins.forEach((c, i) => {
        const k = i % 2 ? 1 : -1;
        const u = (((t * 2.6 * MOVE) / l + Math.floor(i / 2) / MANY + (i % 2) * 0.13) % 1 + 1) % 1;
        const at = hang(side(a, k), side(b, k), sag, k > 0 ? 1 - u : u);
        c.position.set(...at);
        c.scale.setScalar(1.25 * Math.min(1, u * 30, (1 - u) * 30));
        c.rotation.set(0, turn, 0.03 * Math.sin(t * 0.8 + i * 1.9) * MOVE);
      });
    },
  };
}

// Banderines de tela colgados de una soga.
const CLOTH = [0xf4644e, 0xfff0d8, 0x3fb8ac, 0xffbf52];
export function pennants(ropes: readonly { a: Point; b: Point; sag: number }[]): THREE.Mesh | null {
  const [pos, col, drop, idx]: number[][] = [[], [], [], []];
  const c = new THREE.Color();
  ropes.forEach(({ a, b, sag }, q) => {
    const n = Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 1.05);
    for (let i = 0; i < n; i++) {
      const [p, s] = [hang(a, b, sag, (i + 0.12) / n), hang(a, b, sag, (i + 0.88) / n)];
      const at = pos.length / 3;
      pos.push(...p, ...s, (p[0] + s[0]) / 2, (p[1] + s[1]) / 2 - 1.05, (p[2] + s[2]) / 2);
      drop.push(0, 0, 1);
      c.set(CLOTH[(i + q) % CLOTH.length]);
      for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
      idx.push(at, at + 1, at + 2);
    }
  });
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('drop', new THREE.Float32BufferAttribute(drop, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'golf-pennants';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: air.time, uWind: air.wind });
    sh.vertexShader = 'attribute float drop; uniform float uTime; uniform vec3 uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  transformed.xz += uWind.xz * drop * uWind.y * (0.34 + 0.22 * sin(uTime * 3.1 + position.x * 0.9 + position.z * 0.7)) * ${MOVE.toFixed(2)};`);
  };
  mat.userData.inkNormal = new THREE.MeshBasicMaterial({ visible: false });
  const m = new THREE.Mesh(g, mat);
  m.name = 'banderines';
  return m;
}

// Barcas que bajan por el río con el farol encendido.
export function boats(river: River, many: number, hole: Hole, shape: THREE.BufferGeometry, solid: THREE.Material): Feature {
  const group = new THREE.Group();
  const near = river.filter((q) => q.z > hole.z0 - 90 && q.z < hole.z0 + hole.nz + 20);
  const all = Array.from({ length: many }, () => {
    const m = new THREE.Mesh(shape, solid);
    m.scale.setScalar(1.15);
    m.name = 'barca';
    group.add(m);
    return m;
  });
  return {
    group,
    update(t) {
      all.forEach((m, i) => {
        const u = (((t * 1.5 * MOVE) / ((near.length - 1) * 12) + i / many) % 1) * (near.length - 1.01);
        const [k, f] = [Math.floor(u), u % 1];
        const [p, q] = [near[k], near[k + 1]];
        const shift = Math.sin(i * 2.4) * p.r * 0.35;
        m.position.set(p.x + (q.x - p.x) * f + shift, 0.2 + 0.06 * Math.sin(t * 1.1 + i * 2), p.z + (q.z - p.z) * f);
        m.rotation.set(0.03 * Math.sin(t * 0.9 + i) * MOVE, Math.atan2(-(q.z - p.z), q.x - p.x) + 0.08 * Math.sin(t * 0.25 + i), 0);
      });
    },
  };
}
