// Las piezas propias de cada Hoyo: el pueblito sobre el agua, el faro y la ballena con su cría (G-10); los puentes, las ruinas y la feria (G-12);
// el castillo de arena, el arco y el molino (G-13); el árbol, la caracola, el fósil, el pulpo, los globos y la casa club (G-14).
import * as THREE from 'three';
import { smooth, YARD } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import { air, assemble, MOVE, reduced } from './kit';
import type { Kit, Model, Placed } from './kit';
import type { Landmark } from './scenes';
import { foamRings } from './water';

export interface Wonder { group: THREE.Group; update(t: number): void }
const rad = Math.PI / 180;

// Piezas quietas de un mismo archivo en una sola malla, con espuma en las que tocan el agua.
export function cluster(name: string, list: readonly Placed[], m: Model, kit: Kit): Wonder {
  const mat = m.material.clone();
  mat.userData = {};
  mat.vertexColors = true;
  const body = new THREE.Mesh(assemble(m.pieces, list)!, mat);
  body.name = name;
  body.castShadow = body.receiveShadow = true;
  const group = new THREE.Group();
  group.add(body);
  for (const [piece, g] of m.pieces) {
    const wet = list.filter((p) => p.piece === piece && p.y < 0.2);
    if (wet.length) group.add(foamRings(kit, wet, g));
  }
  return { group, update: () => undefined };
}

// Lo que choca con la pelota: apoya a la altura que usa la simulación (`blockY`), así se ve donde rebota.
export function grounded(hole: Hole, l: Landmark, m: Model, kit: Kit): Wonder {
  const [main] = m.pieces.keys();
  const on = (piece: string, x: number, y: number, turn: number, size = 1): Placed => ({ piece, x: x * YARD, y: hole.height(x * YARD, -y * YARD) - l.sink, z: -y * YARD, turn: turn * rad, size });
  const first = on(main, l.x, l.y, l.turn, l.size);
  if (Number.isFinite(hole.blockY)) first.y = hole.blockY - l.sink;
  const list = [first, ...(l.parts ?? []).map((p) => on(...p))];
  return cluster(l.file, list, m, kit);
}

const KITES = [[0xff6f61, 0xfff3d6, 0xffd25e], [0x28b9bd, 0xfff3d6, 0xff8f6b], [0xffd25e, 0xff6f61, 0x9a82d8]];
function kite(tints: readonly number[]): THREE.BufferGeometry {
  const pts: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  const tri = (tint: number, ...p: number[]): void => {
    pts.push(...p);
    for (let i = 0; i < 3; i++) c.set(tint).toArray(col, col.length);
  };
  const [top, side, low] = [1.9, 1.5, -2.6];
  tri(tints[0], 0, top, 0, -side, 0.4, -0.25, 0, 0.4, 0.2);
  tri(tints[1], 0, top, 0, 0, 0.4, 0.2, side, 0.4, -0.25);
  tri(tints[2], 0, low, 0, 0, 0.4, 0.2, -side, 0.4, -0.25);
  tri(tints[0], 0, low, 0, side, 0.4, -0.25, 0, 0.4, 0.2);
  // La cola: moños de a dos, cada vez más chicos.
  for (let i = 0; i < 6; i++) {
    const [y, x, s] = [low - 0.9 * (i + 0.7), Math.sin(i * 1.1) * 0.28, 0.42 - i * 0.035];
    for (const d of [-1, 1]) tri(tints[i % 3], x, y, 0, x + d * s, y + s * 0.55, 0, x + d * s, y - s * 0.55, 0);
    tri(0xfff3d6, x - 0.05, y, 0, x + 0.05, y, 0, Math.sin((i - 1) * 1.1) * 0.28, y + 0.9, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
// Barriletes que se mecen atados en la playa.
export function flyKites(hole: Hole, l: Landmark, group: THREE.Group): (t: number) => void {
  const cloth = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const thread = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
  const kites = (l.kites ?? []).map(([x, y, high], i) => {
    const from = new THREE.Vector3(x * YARD, Math.max(0, hole.height(x * YARD, -y * YARD)) + 0.9, -y * YARD);
    const body = new THREE.Mesh(kite(KITES[i % 3]), cloth);
    const line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9 * 3), 3)), thread);
    line.frustumCulled = false;
    line.userData.noInk = true;
    group.add(body, line);
    return { from, body, line, high, i };
  });
  return (t) => {
    const w = air.wind.value;
    for (const { from, body, line, high, i } of kites) {
      const a = t * (0.32 + i * 0.05) + i * 2.1;
      // Se va con el viento y dibuja un ocho perezoso.
      body.position.set(from.x + w.x * high * 0.5 + Math.sin(a) * 3.2 * MOVE, from.y + high + Math.sin(a * 2) * 1.1 * MOVE, from.z + w.z * high * 0.5 + Math.cos(a) * 1.4 * MOVE);
      body.rotation.set(-0.25, 0.25 * Math.sin(a * 0.7), Math.sin(a + 0.6) * 0.24 * MOVE - w.x * 0.2);
      const p = line.geometry.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < 9; k++) {
        const u = k / 8;
        p.setXYZ(k, from.x + (body.position.x - from.x) * u, from.y + (body.position.y + 0.3 - from.y) * u - Math.sin(u * Math.PI) * 2.2, from.z + (body.position.z - from.z) * u);
      }
      p.needsUpdate = true;
    }
  };
}
// El molino: una vuelta de aspas cada 16 s, con barriletes en la playa.
export function windmill(hole: Hole, l: Landmark, m: Model): Wonder {
  const group = new THREE.Group();
  const root = new THREE.Group();
  root.position.set(l.x * YARD, hole.blockY - l.sink, -l.y * YARD);
  root.rotation.y = l.turn * rad;
  root.scale.setScalar(l.size);
  const tower = new THREE.Mesh(m.pieces.get('molino'), m.material);
  const sails = new THREE.Mesh(m.pieces.get('aspas'), m.material);
  sails.position.set(0, 0.73 * 20, 0.255 * 20);
  for (const o of [tower, sails]) o.castShadow = o.receiveShadow = true;
  root.add(tower, sails);
  group.add(root);
  const fly = flyKites(hole, l, group);
  return {
    group,
    update(t) {
      sails.rotation.z = (reduced ? 0 : -t) * ((2 * Math.PI) / 16);
      fly(t);
    },
  };
}

// Puentes de tramos que cuelgan entre torres: cada punta apoya en el pasto y las torres del medio van paradas en el agua.
const SPAN = 14; // m que mide un tramo
const DECK = 2.6; // m del piso sobre el mar
export function bridges(hole: Hole, l: Landmark, m: Model, kit: Kit): Wonder {
  const list: Placed[] = [];
  for (const [x0, y0, x1, y1] of l.spans ?? []) {
    const [ax, az, bx, bz] = [x0 * YARD, -y0 * YARD, x1 * YARD, -y1 * YARD];
    const long = Math.hypot(bx - ax, bz - az);
    const n = Math.max(2, Math.round(long / SPAN));
    const turn = Math.atan2(bx - ax, bz - az);
    const at = (i: number): [number, number, number] => {
      const [x, z] = [ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n];
      return [x, i === 0 || i === n ? hole.height(x, z) + 0.12 : Math.max(DECK, hole.height(x, z) + 0.8), z];
    };
    for (let i = 0; i <= n; i++) {
      const [x, y, z] = at(i);
      list.push({ piece: 'torre', x, y, z, turn, size: 1 });
      if (i === n) break;
      const [u, v, w] = at(i + 1);
      const run = Math.hypot(u - x, w - z);
      list.push({ piece: 'tramo', x: (x + u) / 2, y: (y + v) / 2, z: (z + w) / 2, turn, tilt: -Math.atan2(v - y, run), size: Math.hypot(run, v - y) / SPAN });
    }
  }
  const own = cluster('puente', list, m, kit);
  // La espuma, solo en las torres que están en el agua.
  own.group.add(foamRings(kit, list.filter((p) => p.piece === 'torre' && hole.field('land', p.x, p.z) > 0), m.pieces.get('torre')!));
  return own;
}

// La feria: una noria que da una vuelta cada 80 s, con las cabinas siempre derechas, y los puestos alrededor.
const CABINS = [0xff7a6c, 0xffd25e, 0x4fd0cf, 0xb79bf0, 0xfff6ea];
export function fair(hole: Hole, l: Landmark, m: Model, kit: Kit): Wonder {
  const stalls = (l.parts ?? []).map(([piece, x, y, turn, size = 1]): Placed => ({ piece, x: x * YARD, y: hole.height(x * YARD, -y * YARD) - 0.05, z: -y * YARD, turn: turn * rad, size }));
  const { group } = cluster('puestos', stalls, m, kit);
  const root = new THREE.Group();
  const [x, z] = [l.x * YARD, -l.y * YARD];
  // Apoya en el punto más alto de su lugar; hacia abajo sigue un zócalo de piedra.
  const [wide, deep] = [0.255 * 36, 0.15 * 36];
  let y = -Infinity;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) y = Math.max(y, hole.height(x + i * wide * l.size, z + j * deep * l.size));
  root.position.set(x, y - l.sink, z);
  root.rotation.y = l.turn * rad;
  root.scale.setScalar(l.size);
  const base = new THREE.Mesh(m.pieces.get('pie'), m.material);
  const wheel = new THREE.Mesh(m.pieces.get('rueda'), m.material);
  const cabins = new THREE.InstancedMesh(m.pieces.get('gondola')!, m.material, 10);
  const hub = 0.52 * 36;
  const ring = 0.4 * 36;
  wheel.position.y = hub;
  cabins.frustumCulled = false;
  const tint = new THREE.Color();
  for (let i = 0; i < 10; i++) cabins.setColorAt(i, tint.set(CABINS[i % 5]));
  for (const o of [base, wheel, cabins]) o.castShadow = o.receiveShadow = true;
  const foot = new THREE.Mesh(new THREE.BoxGeometry(wide * 2 + 0.7, 4, deep * 2 + 0.7).translate(0, -2.05, 0), new THREE.MeshLambertMaterial({ color: 0xe9dcc4 }));
  foot.receiveShadow = true;
  root.add(foot, base, wheel, cabins);
  group.add(root);
  const [mat, spin] = [new THREE.Matrix4(), new THREE.Quaternion()];
  const [pos, size, axis] = [new THREE.Vector3(), new THREE.Vector3(1.12, 1.12, 0.78), new THREE.Vector3(0, 0, 1)];
  return {
    group,
    update(t) {
      const a = (reduced ? 0 : t) * ((2 * Math.PI) / 80);
      wheel.rotation.z = -a;
      for (let i = 0; i < 10; i++) {
        const b = a + (i * Math.PI) / 5;
        spin.setFromAxisAngle(axis, 0.05 * Math.sin(t * 0.9 + i * 1.7) * MOVE); // se hamacan apenas
        cabins.setMatrixAt(i, mat.compose(pos.set(Math.sin(b) * ring, hub + Math.cos(b) * ring, 0), spin, size));
      }
      cabins.instanceMatrix.needsUpdate = true;
    },
  };
}

// Cabañas iguales en una sola malla; cada techo con su tono de paja.
export function village(l: Landmark, m: Model, kit: Kit): Wonder {
  const tints = [0xffffff, 0xfff1dc, 0xf4ead8, 0xffe9d0, 0xf8f6ea];
  const huts = [[l.x, l.y, l.turn, l.size] as const, ...(l.more ?? [])].map(([x, y, turn, size = l.size], i): Placed => ({ piece: 'hut', x: x * YARD, y: -l.sink, z: -y * YARD, turn: turn * rad, size, tint: tints[i % 5] }));
  const mat = m.material.clone();
  mat.userData = {};
  mat.vertexColors = true;
  const body = new THREE.Mesh(assemble(new Map([['hut', m.geometry]]), huts)!, mat);
  body.name = 'palafitos';
  body.castShadow = body.receiveShadow = true;
  const group = new THREE.Group();
  group.add(body, foamRings(kit, huts, m.geometry));
  return { group, update: () => undefined };
}

// El faro en su loma. De día la linterna apenas destella cuando la lente te mira.
export function lighthouse(hole: Hole, group: THREE.Group, m: Model, sink: number): Wonder {
  group.position.y = hole.height(group.position.x, group.position.z) - sink;
  const body = new THREE.Mesh(m.geometry, m.material);
  body.castShadow = body.receiveShadow = true;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: air.time },
    vertexShader: `uniform float uTime; varying vec2 vP; varying float vK;
void main() {
  vP = uv * 2.0 - 1.0; vec4 w = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0); vec3 to = cameraPosition - w.xyz;
  vK = 0.22 + 0.78 * pow(abs(cos(atan(to.x, to.z) - uTime * ${(0.42 * MOVE).toFixed(3)})), 40.0);
  vec4 v = viewMatrix * w; v.xyz += normalize(-v.xyz) * 3.4; v.xy += position.xy * (7.0 + 11.0 * vK); gl_Position = projectionMatrix * v;
}`,
    fragmentShader: `varying vec2 vP; varying float vK;
void main() {
  float r = length(vP), star = max(0.0, 1.0 - abs(vP.x * vP.y) * 90.0) * smoothstep(1.0, 0.1, r);
  float a = (exp(-r * r * 9.0) * smoothstep(1.0, 0.6, r) + star * 0.45 * vK) * vK;
  gl_FragColor = vec4(vec3(1.0, 0.90, 0.62) * a, a);
  #include <colorspace_fragment>
}`,
  }));
  glow.position.y = 0.765 * 26;
  glow.userData.noInk = true;
  glow.renderOrder = 3;
  glow.frustumCulled = false;
  group.add(body, glow);
  return { group, update: () => undefined };
}

// La ballena y su cría: salen, soplan, pasean un rato y se van levantando la cola. Un paseo cada 34 s, sin apuro.
const WALK = 34;
export function whales(l: Landmark, m: Model, kit: Kit): Wonder {
  const group = new THREE.Group();
  const one = (size: number, late: number, dx: number, dz: number): ((t: number) => void) => {
    const root = new THREE.Group();
    root.rotation.y = l.turn * rad;
    root.scale.setScalar(size);
    const bend = { value: 0 };
    const mat = m.material.clone();
    mat.userData = {};
    mat.customProgramCacheKey = () => 'golf-whale';
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTime: air.time, uBend: bend });
      // La cola sube y baja, y las aletas acompañan. Donde toca el agua lleva un borde de espuma.
      sh.vertexShader = 'uniform float uTime, uBend; varying float vSeaY; varying vec2 vSeaP;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  float tail = smoothstep(-0.5, -11.5, position.z); transformed.y += tail * tail * (uBend + 0.55 * sin(uTime * 1.3 + ${late.toFixed(1)}));
  transformed.y += smoothstep(2.2, 5.5, abs(position.x)) * step(-3.0, position.z) * 0.5 * sin(uTime * 1.1 + ${late.toFixed(1)});`)
        .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 seaW = modelMatrix * vec4(transformed, 1.0); vSeaY = seaW.y; vSeaP = seaW.xz;');
      sh.fragmentShader = 'uniform float uTime; varying float vSeaY; varying vec2 vSeaP;\n' + sh.fragmentShader
        .replace('#include <opaque_fragment>', 'float lap = vSeaY - 0.16 - 0.10 * sin(vSeaP.x * 1.9 + uTime * 0.9) * sin(vSeaP.y * 1.7 - uTime * 0.7);\noutgoingLight = mix(outgoingLight, vec3(0.90, 0.97, 0.98), 1.0 - smoothstep(-0.05, 0.05, lap));\n#include <opaque_fragment>');
    };
    const body = new THREE.Mesh(m.geometry, mat);
    body.name = 'ballena';
    body.userData.noInk = true; // se deforma en el shader y ya trae su tinta pintada
    body.rotation.order = 'YXZ';
    // El soplido: un surtidor dibujado que mira siempre a la cámara, sube, se abre en dos y se deshace.
    const jet = { value: 0 };
    const spout = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, uniforms: { uTime: air.time, uK: jet, uFoam: { value: kit.foam } },
      vertexShader: `varying vec2 vP;
void main() {
  vP = vec2(uv.x * 2.0 - 1.0, uv.y); vec4 w = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0); vec2 f = normalize(cameraPosition.xz - w.xz); float s = length(modelMatrix[1].xyz);
  w.xyz += (vec3(f.y, 0.0, -f.x) * position.x * 6.4 + vec3(0.0, position.y * 6.8, 0.0)) * s; gl_Position = projectionMatrix * viewMatrix * w;
}`,
      fragmentShader: `uniform float uTime, uK; uniform sampler2D uFoam; varying vec2 vP;
void main() {
  float n = texture2D(uFoam, vec2(vP.x * 0.21, vP.y * 0.16 - uTime * 0.16)).b - 0.5, ax = abs(vP.x + n * 0.10);
  float high = 0.92 * smoothstep(0.0, 0.22, uK) * (1.0 - 0.30 * smoothstep(0.55, 1.0, uK)), open = 0.25 + 0.55 * smoothstep(0.08, 0.60, uK);
  float u = ax / open, arc = high * (0.80 + 0.20 * sin(min(u, 1.0) * 3.0) - 0.62 * u * u * u); // cada copete sube un poco y cae
  float cap = (0.105 + 0.10 * n) * (1.0 - 0.55 * u) * smoothstep(0.0, 0.15, uK) - abs(vP.y - arc) * 0.8;
  float stem = min(0.050 + 0.085 * vP.y + 0.10 * n - ax, arc - vP.y);
  float d = max(u < 1.0 ? cap : -1.0, stem) - 0.17 * smoothstep(0.50, 1.0, uK) * (0.75 + n + 0.6 * (1.0 - vP.y)); // se deshace desde abajo
  if (d < 0.0) discard;
  gl_FragColor = vec4(mix(vec3(0.50, 0.86, 0.92), vec3(0.97, 1.0, 1.0), smoothstep(0.012, 0.020, d + 0.02 * n)), 1.0);
  #include <colorspace_fragment>
}`,
    }));
    spout.frustumCulled = false;
    spout.renderOrder = 2; // después del mar
    spout.userData.noInk = true;
    const ring = foamRings(kit, [{ piece: '', x: 0, y: -l.sink, z: 0, turn: 0, size: 1 }], m.geometry);
    root.add(body, spout, ring);
    group.add(root);
    const [sx, sz] = [Math.sin(l.turn * rad), Math.cos(l.turn * rad)];
    return (time) => {
      const t = reduced ? 8 : (time + WALK - 3 - late) % WALK;
      const up = smooth(0, 4, t); // sale
      const dive = smooth(15, 21, t); // y se va
      const go = 1.5 * Math.min(t, 21);
      root.visible = t < 22.5;
      root.position.set((l.x * YARD) + dx + sx * go, 0, -l.y * YARD + dz + sz * go);
      body.position.y = -l.sink - 5.5 * (1 - up) - 11 * dive * dive + 0.16 * Math.sin(time * 0.9 + late) * MOVE;
      body.rotation.x = -0.16 * (1 - up) + 0.62 * smooth(14.5, 20, t); // nariz arriba al salir, abajo al hundirse
      bend.value = 2.6 * smooth(15, 18.5, t) - 1.2 * smooth(18.5, 21, t);
      const wet = smooth(2.2, 4.5, t) * (1 - smooth(15.5, 18.5, t));
      ring.visible = wet > 0.02;
      ring.scale.set(0.4 + 0.6 * wet, 1, 0.4 + 0.6 * wet);
      // Dos soplidos por paseo.
      jet.value = t > 4.5 && t < 7 ? (t - 4.5) / 2.5 : t > 11 && t < 13.5 ? (t - 11) / 2.5 : 0;
      spout.visible = jet.value > 0 && !reduced;
      spout.position.set(0, body.position.y + 3.0, 3.6);
    };
  };
  const steps = [one(l.size, 0, 0, 0), one(l.size * 0.48, 1.7, 8.5, 5.5)];
  return { group, update: (t) => steps.forEach((s) => s(t)) };
}

// La casa club del final, con barriletes de fiesta.
export function clubhouse(hole: Hole, l: Landmark, m: Model, kit: Kit): Wonder {
  const { group } = grounded(hole, l, m, kit);
  return { group, update: flyKites(hole, l, group) };
}

// El pulpo: flota y se hamaca; los brazos se mecen cada uno a su tiempo, más en la punta que en la base.
export function octopus(l: Landmark, m: Model, kit: Kit): Wonder {
  const group = new THREE.Group();
  const head = new THREE.Mesh(m.pieces.get('pulpo'), m.material);
  head.position.set(l.x * YARD, -l.sink, -l.y * YARD);
  head.rotation.order = 'YXZ';
  head.scale.setScalar(l.size);
  head.castShadow = head.receiveShadow = true;
  const arm = m.material.clone();
  arm.userData = {};
  arm.customProgramCacheKey = () => 'golf-arm';
  arm.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = air.time;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  float up = max(position.y, 0.0) * 0.115, late = modelMatrix[3].x * 0.37;
  transformed.x += up * up * ${(1.5 * MOVE).toFixed(2)} * sin(uTime * 0.8 + late - up * 1.3);
  transformed.z += up * up * ${(0.9 * MOVE).toFixed(2)} * sin(uTime * 0.6 + late * 1.7);`);
  };
  const arms = (l.parts ?? []).map(([piece, x, y, turn, size = 1]): Placed => ({ piece, x: x * YARD, y: 0, z: -y * YARD, turn: turn * rad, size }));
  for (const p of arms) {
    const o = new THREE.Mesh(m.pieces.get(p.piece), arm);
    o.position.set(p.x, p.y, p.z);
    o.rotation.y = p.turn;
    o.scale.setScalar(p.size);
    o.userData.noInk = true; // se deforma en el shader y ya trae su tinta pintada
    group.add(o, foamRings(kit, [p], m.pieces.get(p.piece)));
  }
  group.add(head, foamRings(kit, [{ piece: 'pulpo', x: head.position.x, y: -l.sink, z: head.position.z, turn: l.turn * rad, size: l.size }], m.pieces.get('pulpo')));
  return {
    group,
    update(t) {
      head.position.y = -l.sink + 0.22 * Math.sin(t * 0.7) * MOVE;
      head.rotation.set(0.03 * Math.sin(t * 0.7 + 0.8) * MOVE, l.turn * rad + 0.10 * Math.sin(t * 0.23) * MOVE, 0.035 * Math.sin(t * 0.5) * MOVE);
    },
  };
}

// Globos que suben, bajan y derivan muy despacio, todos lejos de la línea de juego.
export function balloons(l: Landmark, m: Model): Wonder {
  const group = new THREE.Group();
  const kinds = [...m.pieces.values()];
  const all = (l.kites ?? []).map(([x, y, high], i) => {
    const o = new THREE.Mesh(kinds[i % kinds.length], m.material);
    o.scale.setScalar(l.size * (0.92 + 0.08 * (i % 3)));
    group.add(o);
    return { o, x: x * YARD, y: high, z: -y * YARD, i };
  });
  return {
    group,
    update(t) {
      for (const { o, x, y, z, i } of all) {
        const a = t * 0.05 + i * 1.7;
        o.position.set(x + Math.sin(a) * 3.5 * MOVE, y + Math.sin(t * 0.21 + i * 2.3) * 1.3 * MOVE, z + Math.cos(a * 0.8) * 3 * MOVE);
        o.rotation.set(0.02 * Math.sin(t * 0.5 + i) * MOVE, i * 1.1 + t * 0.03 * MOVE, 0.025 * Math.sin(t * 0.43 + i * 1.3) * MOVE);
      }
    },
  };
}
