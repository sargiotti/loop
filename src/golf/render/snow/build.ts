// Arma lo que rodea a un Hoyo de Cumbre Nevada: paredes, cumbres, mar de nubes, bosque, molinos que giran, refugios, faroles y la nieve que cae.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { MILL, random, YARD } from '../../sim/hole';
import { millTurn, walkerAt } from '../../sim/ball';
import type { Hole, Tree, Walker } from '../../sim/hole';
import { px } from '../resolution';
import { air, assemble, loadKit, model, MOVE, shared, texture } from '../beach/kit';
import type { Kit, Palette, Placed } from '../beach/kit';
import { toLine } from '../beach/plants';
import type { Around } from '../canyon/build';
import { board, toShots } from '../canyon/backdrop';
import { lit, pennants } from '../canyon/features';
import { bridge, lanterns, rope } from '../canyon/lanterns';
import type { Lamp, Point } from '../canyon/lanterns';
import { lampPower, snowStage } from './light';
import { cloudSea, peaks } from './peaks';
import type { Peak } from './peaks';
import { pines } from './pines';
import { forest, range } from './range';
import { snowScene } from './scenes';
import { settle } from './settle';
import { snowSky } from './sky';

const low = quality.level === 'low';
const rad = Math.PI / 180;
const PALETTE: Palette = { rough: 0xf8fbff, semi: 0xbdeed2, fairway: 0x8ce8b0, green: 0xbcffcc, fringe: 0x7edca6, sand: 0xe6eeff, bunker: 0xffe7b0, bed: 0x9fdcf2, tee: 0x94eab4 };
let snowKit: Promise<Kit & { roca: THREE.Texture }> | null = null;
function loadSnow(): Promise<Kit & { roca: THREE.Texture }> {
  return (snowKit ??= Promise.all([loadKit(), texture('roca-canon.webp', false, [128, 0, 128, 255]), model('nieve')]).then(([kit, roca, m]) => {
    if (!m) snowKit = null;
    return { ...kit, palette: PALETTE, roca, pieces: m?.pieces ?? new Map(), solid: m?.material ?? shared(new THREE.MeshLambertMaterial()) };
  }));
}

interface Glow { x: number; y: number; z: number; size: number }
// Resplandor tibio: una mancha de luz que siempre mira a la cámara.
export function glows(list: readonly Glow[], power: number): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(Float32Array.from(list.flatMap((l) => [l.x, l.y, l.z, l.size])), 4));
  g.instanceCount = list.length;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, uniforms: { uTime: air.time, uPower: { value: power } },
    vertexShader: `attribute vec4 spot; uniform float uTime, uPower; varying vec2 vQ; varying float vK;
void main() { vec4 m = viewMatrix * vec4(spot.xyz, 1.0); float far = -m.z; m.xy += position.xy * spot.w; m.z += min(spot.w * 0.25, far * 0.3); vQ = position.xy * 2.0;
  vK = uPower * (0.94 + 0.06 * sin(uTime * 2.3 + spot.x * 5.0) * sin(uTime * 3.7 + spot.z * 3.0)) * (1.0 - 0.7 * smoothstep(80.0, 420.0, far)); gl_Position = projectionMatrix * m; }`,
    fragmentShader: 'varying vec2 vQ; varying float vK; void main() { float d = max(0.0, 1.0 - length(vQ)); gl_FragColor = vec4(vec3(1.0, 0.60, 0.26) * vK * d * d * (0.35 + 0.65 * d) * 0.55, 1.0); }',
  }));
  m.frustumCulled = false;
  m.renderOrder = 3;
  m.userData.noInk = true;
  m.name = 'resplandor';
  return m;
}

// Copos: un cubo de aire que va con la cámara. Pocos y lentos.
function snowfall(much: number): THREE.Points {
  const n = Math.round((low ? 240 : 620) * much);
  const r = random(5);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 3 }, () => r()), 3));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, uniforms: { uTime: air.time, uWind: air.wind, uPx: px },
    vertexShader: `uniform float uTime, uPx; uniform vec3 uWind; varying float vA;
void main() { float t = uTime * ${MOVE.toFixed(2)}; vec3 box = vec3(46.0, 26.0, 46.0);
  vec3 p = position * box; p.y -= t * (0.7 + 0.6 * fract(position.x * 17.0)); p.xz += uWind.xz * uWind.y * t * 1.6 + vec2(sin(t * 0.7 + position.y * 40.0), cos(t * 0.6 + position.x * 40.0)) * 0.7;
  p = mod(p - cameraPosition, box) - box * 0.5; vec4 q = viewMatrix * vec4(p + cameraPosition, 1.0); float far = -q.z;
  vA = smoothstep(1.2, 3.0, far) * (1.0 - smoothstep(17.0, 23.0, far)) * 0.9; gl_Position = projectionMatrix * q; gl_PointSize = clamp((34.0 + 26.0 * fract(position.z * 23.0)) / max(far, 0.5), 1.4, 9.0) * uPx; }`,
    fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(1.0, 1.0, 1.05, vA * (1.0 - smoothstep(0.55, 1.0, d))); }',
  }));
  m.frustumCulled = false;
  m.renderOrder = 4;
  m.userData.noInk = true;
  m.name = 'copos';
  return m;
}

// Vapor de las termas: bocanadas blandas que suben y se deshacen.
function vapor(list: readonly { x: number; y: number; z: number; size: number }[], noise: THREE.Texture): THREE.Mesh {
  const each = low ? 5 : 9;
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(Float32Array.from(list.flatMap((l) => Array.from({ length: each }, () => [l.x, l.y, l.z, l.size]).flat())), 4));
  g.setAttribute('phase', new THREE.InstancedBufferAttribute(Float32Array.from(list.flatMap((_, k) => Array.from({ length: each }, (__, i) => i / each + k * 0.37))), 1));
  g.instanceCount = list.length * each;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, uniforms: { uTime: air.time, uWind: air.wind, uNoise: { value: noise } },
    vertexShader: `attribute vec4 spot; attribute float phase; uniform float uTime; uniform vec3 uWind; varying vec2 vQ; varying float vK, vP;
void main() { float u = fract(uTime * 0.055 * ${MOVE.toFixed(2)} + phase); vP = phase * 7.0; vQ = position.xy * 2.0; float a = phase * 40.0;
  vec3 at = spot.xyz + vec3(cos(a) * spot.w * 0.45, 0.6 + u * spot.w * 1.25, sin(a) * spot.w * 0.45); at.xz += uWind.xz * uWind.y * u * 4.0;
  vec4 m = viewMatrix * vec4(at, 1.0); m.xy += position.xy * spot.w * (0.55 + 0.95 * u); vK = smoothstep(0.0, 0.18, u) * (1.0 - smoothstep(0.35, 1.0, u)) * smoothstep(3.0, 14.0, -m.z); gl_Position = projectionMatrix * m; }`,
    fragmentShader: `uniform sampler2D uNoise; uniform float uTime; varying vec2 vQ; varying float vK, vP;
void main() { float n = texture2D(uNoise, vQ * 0.11 + vP + uTime * 0.004).b; float d = 1.0 - length(vQ) * (0.86 + 0.5 * n); gl_FragColor = vec4(vec3(0.95, 0.96, 1.04), smoothstep(0.0, 0.55, d) * vK * 0.42); }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = 3;
  m.userData.noInk = true;
  m.name = 'vapor';
  return m;
}

// Lo que se pasea: el dibujo va justo donde la simulación dice que está.
function walkers(list: readonly Walker[], shape: THREE.BufferGeometry, solid: THREE.Material): { mesh: THREE.InstancedMesh; update(beat: number): void } {
  const mesh = new THREE.InstancedMesh(shape, solid, list.length);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  const o = new THREE.Object3D();
  const at = { x: 0, y: 0, z: 0, ahead: 0 };
  return {
    mesh,
    update(beat) {
      list.forEach((w, i) => {
        walkerAt(w, beat, at);
        o.position.set(at.x, at.y, at.z);
        // Las cabinas van de costado, colgadas del cable; los pingüinos patinan inclinados, hamacándose de un pie al otro.
        if (w.kind === 'gondola') o.rotation.set(0, at.ahead - Math.PI / 2, 0.02 * Math.sin(beat * 1.1 + i * 2));
        else o.rotation.set(0.12, at.ahead, 0.13 * Math.sin(beat * 2.6 + i * 1.7), 'YXZ');
        o.scale.setScalar(w.kind === 'gondola' ? 1 : [2, 1.8, 2.15, 1.3, 1.95, 1.75, 1.45][i % 7]);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

const ROOM: Record<string, number> = { cartel: 1.2, cabana: 6.5, piedra1: 2.6, piedra2: 2, farol: 0.7, muneco: 1, observatorio: 7, onsen: 7, mamut: 8.5, iglu: 3, barco: 12, serac: 5, cristal: 5, cascada: 10, arco: 13, puente: 9 };
export async function snow(hole: Hole): Promise<Around & { lamps: { x: number; z: number; r: number }[] }> {
  let scene = snowScene(hole.def.id);
  const other = import.meta.env.DEV ? new URLSearchParams(location.search).get('dusk') : null; // para probar otra hora
  if (other) scene = { ...scene, hour: Number(other) };
  const [kit, ownModel] = await Promise.all([loadSnow(), scene.own && model(scene.own.file)]);
  const stage = snowStage(scene.hour, scene.sun, snowSky(scene.hour, scene.sun, kit.foam));
  const power = lampPower(scene.hour);
  const group = new THREE.Group();
  const placed: Placed[] = [];
  const keep: Around['keep'] = [];
  const pools: { x: number; z: number; r: number }[] = []; // luz tibia sobre la nieve
  const lights: Glow[] = [];
  const put = (piece: string, x: number, z: number, turn: number, size: number, sink = 0): number => {
    const y = hole.top(x, z) - sink;
    placed.push({ piece, x, z, y, turn, size });
    keep.push({ x, z, r: (ROOM[piece] ?? 2) * size });
    return y;
  };
  // Punto de una pieza (metros, visto de frente) en el mundo
  const spot = (x: number, z: number, turn: number, u: number, w: number): [number, number] => [x + u * Math.cos(turn) + w * Math.sin(turn), z - u * Math.sin(turn) + w * Math.cos(turn)];
  const mine: Placed[] = [];
  const own = (piece: string, x: number, z: number, turn: number, size: number, y = hole.top(x, z) - 0.12): void => {
    mine.push({ piece, x, z, y, turn, size, tilt: piece === 'barco' ? -0.06 : 0 });
    keep.push({ x, z, r: (ROOM[piece] ?? 3) * size });
  };
  if (hole.def.id === 'cristales') hole.blocks.forEach((b, i) => own('cristal', b.x, b.z, i * 1.9, (b.top - b.base) / 14.6));
  for (const b of hole.blocks) keep.push({ x: b.x, z: b.z, r: b.r + 1.5 });
  for (const [piece, x, y, turn, size = 1] of scene.own?.at ?? []) {
    const at = (piece === 'serac' && size > 0.5) || piece === 'cristal' ? settle(hole, piece, x * YARD, -y * YARD, size, keep) : [x * YARD, -y * YARD] as const;
    if (!at) continue;
    const [wx, wz] = at;
    // El puente cruza el río en el aire, la cascada cuelga de la pared desde el pie, y el barco quedó atrapado en el hielo
    const base = piece === 'puente' ? hole.top(wx, wz) + 0.35 : piece === 'cascada' ? hole.top(wx, wz + 11) - 0.3 : piece === 'barco' ? hole.top(wx, wz) - 0.4 : undefined; // los seracs chicos van contra el casco
    own(piece, wx, wz, turn * rad, size, base);
  }
  const plank = board(hole);
  for (const [piece, x, y, turn, size = 1] of [plank, ...scene.props]) {
    const at = piece === 'cartel' ? [x * YARD, -y * YARD] as const : settle(hole, piece, x * YARD, -y * YARD, size, keep);
    if (!at) continue;
    const [wx, wz, a] = [...at, turn * rad];
    const floor = put(piece, wx, wz, a, size, piece.startsWith('piedra') ? 0.25 : piece === 'cabana' ? 0.3 : 0.05);
    if (piece === 'cabana') {
      for (const [u, h, w, s] of [[1.65, 2.6, 2.9, 5], [-0.8, 2.7, 2.9, 3.6], [0, 4.7, 2.6, 3]]) {
        const [gx, gz] = spot(wx, wz, a, u * size, w * size);
        lights.push({ x: gx, y: floor + h * size, z: gz, size: s * size });
      }
      const [gx, gz] = spot(wx, wz, a, 0.6 * size, 5.4 * size);
      pools.push({ x: gx, z: gz, r: 6.5 * size });
    }
    if (piece === 'cartel') {
      const [gx, gz] = spot(wx, wz, a, 1.15 * size, 0.05 * size);
      lights.push({ x: gx, y: floor + 1.27 * size, z: gz, size: 1.7 });
    }
  }
  // Los faroles del camino: uno cada tanto, de un lado y del otro de la calle, donde el piso es parejo y no molestan al tiro
  const n = { x: 0, y: 1, z: 0 };
  const trail: (readonly [number, number, number])[] = [...(scene.lamps ?? [])];
  const way = [hole.def.tee, ...hole.def.route, hole.def.pin];
  for (let i = 1, side = 1; i < way.length; i++) {
    const [a, b] = [way[i - 1], way[i]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    for (let t = i === 1 ? 14 : 20; t < long - 6; t += 36, side = -side) {
      for (let off = 11; off < 44; off += 1.5) {
        const [x, y] = [a[0] + ux * t + uy * off * side, a[1] + uy * t - ux * off * side];
        const [wx, wz] = [x * YARD, -y * YARD];
        if (hole.field('fairway', wx, wz) < 3.2 || hole.field('green', wx, wz) < 6 || hole.field('ice', wx, wz) < 1.5 || hole.field('bunker', wx, wz) < 2 || toShots(hole, wx, wz) < 9) continue;
        if (hole.field('land', wx, wz) > -34.5 || hole.normal(wx, wz, n).y < 0.95) break;
        if (keep.some((q) => Math.hypot(q.x - wx, q.z - wz) < q.r + 1) || hole.trees.some((q) => Math.hypot(q.x - wx, q.z - wz) < q.r + 1.2)) continue;
        trail.push([x, y, (Math.atan2(uy * side, ux * side) * 180) / Math.PI + 90]);
        break;
      }
    }
  }
  for (const [x, y, turn] of trail) {
    const [wx, wz, a] = [x * YARD, -y * YARD, turn * rad];
    const floor = put('farol', wx, wz, a, 1, 0.05);
    const [gx, gz] = spot(wx, wz, a, 0.76, 0);
    lights.push({ x: gx, y: floor + 2.86, z: gz, size: 3.4 });
    pools.push({ x: gx, z: gz, r: 6 });
  }

  // Banderines de farol a farol y puentes de pared a pared
  const [ropes, cloth, paper]: [{ a: Point; b: Point; sag: number; r?: number }[], { a: Point; b: Point; sag: number }[], Lamp[]] = [[], [], []];
  for (const line of scene.flags ?? []) {
    const tops = line.map(([x, y], i): Point => {
      const [wx, wz] = settle(hole, 'farol', x * YARD, -y * YARD, 1, keep) ?? [x * YARD, -y * YARD];
      const [p, q] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
      const turn = Math.atan2(q[1] - p[1], q[0] - p[0]) + Math.PI / 2;
      const floor = put('farol', wx, wz, turn, 1, 0.05);
      const [gx, gz] = spot(wx, wz, turn, 0.76, 0);
      lights.push({ x: gx, y: floor + 2.86, z: gz, size: 3 });
      return [wx, floor + 3.5, wz];
    });
    for (let i = 1; i < tops.length; i++) for (const list of [ropes, cloth]) list.push({ a: tops[i - 1], b: tops[i], sag: 0.05 * Math.hypot(tops[i][0] - tops[i - 1][0], tops[i][2] - tops[i - 1][2]) });
  }
  scene.bridges?.forEach(([x0, y0, x1, y1], i) => {
    const at = (x: number, y: number): Point => [x * YARD, hole.far(x * YARD, -y * YARD) + 0.1, -y * YARD];
    const [a, b] = [at(x0, y0), at(x1, y1)];
    const made = bridge(a, b, 0.07 * Math.hypot(a[0] - b[0], a[2] - b[2]), 2.2, i + 3);
    group.add(made.group);
    paper.push(...made.lamps);
    ropes.push(...made.ropes);
  });
  const moving: ReturnType<typeof walkers>[] = [];
  const ownSolid = ownModel ? lit(ownModel.material, power, false) : null;
  if (ownModel && ownSolid) {
    for (const kind of ['pinguino', 'gondola'] as const) {
      const [list, shape] = [hole.movers.filter((w) => w.kind === kind), ownModel.pieces.get(kind)];
      if (!list.length || !shape) continue;
      const made = walkers(list, shape, ownSolid);
      moving.push(made);
      group.add(made.mesh);
    }
    // El cable, y una torre en cada punto donde cambia de tramo
    for (const { kind, path } of hole.def.movers ?? []) {
      if (kind !== 'gondola') continue;
      const tops = path.map(([x, y, h]): Point => [x * YARD, h! + 5.7, -y * YARD]);
      tops.forEach((p, i) => {
        if (i) ropes.push({ a: tops[i - 1], b: p, sag: 0.0274 * Math.hypot(p[0] - tops[i - 1][0], p[2] - tops[i - 1][2]), r: 0.07 });
        if (!i || i === tops.length - 1) return;
        const base = hole.far(p[0], p[2]) - 1;
        own('torre', p[0], p[2], Math.atan2(-(tops[i + 1][2] - p[2]), tops[i + 1][0] - p[0]), (p[1] - base) / 56.5, base);
      });
    }
  }
  const strings = rope(ropes);
  const flagsMesh = pennants(cloth);
  if (strings) group.add(strings);
  if (flagsMesh) group.add(flagsMesh);
  if (paper.length) group.add(lanterns(paper, power));
  if (scene.steam) group.add(vapor(scene.steam.map(([x, y, size]) => ({ x: x * YARD, y: hole.top(x * YARD, -y * YARD), z: -y * YARD, size })), kit.foam));

  // Molinos
  const sails: { mesh: THREE.Mesh; every: number }[] = [];
  const [tower, vanes] = [kit.pieces.get('molino'), kit.pieces.get('aspas')];
  const solid = lit(kit.solid, power, false);
  for (const m of hole.mills) {
    keep.push({ x: m.x, z: m.z, r: 5.5 * m.size });
    if (!tower || !vanes) continue;
    const root = new THREE.Group();
    root.position.set(m.x, m.foot - 0.2, m.z);
    root.rotation.y = m.turn;
    root.scale.setScalar(m.size);
    const [a, b] = [new THREE.Mesh(tower, solid), new THREE.Mesh(vanes, solid)];
    b.position.set(0, MILL.axis + 0.2 / m.size, MILL.front);
    for (const o of [a, b]) o.castShadow = o.receiveShadow = true;
    root.add(a, b);
    group.add(root);
    sails.push({ mesh: b, every: m.every });
    for (const [h, w] of [[5.8, 4.2], [10.4, 3.6], [2.2, 5]]) {
      const [gx, gz] = spot(m.x, m.z, m.turn, 0, w * m.size);
      lights.push({ x: gx, y: m.foot + h * m.size, z: gz, size: 3.4 * m.size });
    }
    const [gx, gz] = spot(m.x, m.z, m.turn, 0, 7 * m.size);
    pools.push({ x: gx, z: gz, r: 6 * m.size });
  }

  // La montaña donde está el Hoyo; al fondo, las cumbres y la bruma
  const r = random(hole.def.seed + 61);
  const [cx, cz] = [hole.x0 + hole.nx / 2, hole.z0 + hole.nz / 2];
  const list: Peak[] = [];
  const many = low ? 16 : 26;
  for (let i = 0; i < many; i++) {
    const a = (i / many) * 6.283 + (r() - 0.5) * 0.18;
    const near = i % 2;
    const d = (near ? 640 : 960) + r() * 170 + Math.max(hole.nx, hole.nz) * 0.4;
    const h = (near ? 120 : 240) + r() * (near ? 110 : 190);
    const [x, z] = [cx + Math.sin(a) * d, cz - Math.cos(a) * d];
    list.push({ x, z, r: h * (0.95 + r() * 0.3), h });
    if (r() < 0.7) { // una punta más baja pegada
      const [b, k] = [r() * 6.283, 0.5 + r() * 0.25];
      list.push({ x: x + Math.cos(b) * h * 0.62, z: z + Math.sin(b) * h * 0.62, r: h * k * 1.05, h: h * k });
    }
  }
  const sea = cloudSea(hole, kit, scene.hour);
  sea.position.y = scene.mist ?? -12;
  group.add(range(hole, kit), peaks(list, scene.hour, hole.def.seed), sea, forest(hole, hole.def.seed + 9, scene.treeline ?? 88, scene.forest));
  const small: Tree[] = [];
  for (let tries = 0; small.length < (low ? 26 : 60) && tries < 5000; tries++) {
    const [x, z] = [hole.x0 + r() * hole.nx, hole.z0 + r() * hole.nz];
    const land = hole.field('land', x, z);
    if (land > -8 || hole.field('fairway', x, z) < 5.5 || hole.field('green', x, z) < 9 || hole.field('ice', x, z) < 2.5 || hole.field('bunker', x, z) < 3 || Math.hypot(x - hole.tee.x, z - hole.tee.z) < 11 || toLine(hole, x, z) < 13) continue;
    if (hole.normal(x, z, n).y < 0.86 || keep.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 1.5) || hole.trees.some((q) => Math.hypot(q.x - x, q.z - z) < 3)) continue;
    small.push({ x, z, y: hole.height(x, z), h: 1.3 + r() * 1.7, r: 0.6 + r() * 0.5, turn: r() * 6.283 });
  }
  group.add(...pines([...hole.trees, ...small], hole.def.seed));

  // Piedras sueltas cerca del borde
  for (let k = 0, tries = 0; k < (low ? 5 : 11) && tries < 2500; tries++) {
    const [x, z] = [hole.x0 + r() * hole.nx, hole.z0 + r() * hole.nz];
    const land = hole.field('land', x, z);
    if (land > -14 || land < -36 || hole.field('fairway', x, z) < 5 || hole.field('green', x, z) < 7 || hole.field('ice', x, z) < 3 || toShots(hole, x, z) < 12 || keep.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 4)) continue;
    put(`piedra${1 + (k % 2)}`, x, z, r() * 6.283, 0.4 + r() * 0.5, 0.2);
    k++;
  }
  const things = assemble(kit.pieces, placed);
  if (things) {
    const m = new THREE.Mesh(things, lit(kit.solid, power, true));
    m.name = 'utileria';
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  const special = ownModel && ownSolid && assemble(ownModel.pieces, mine);
  if (special) {
    const m = new THREE.Mesh(special, lit(ownModel.material, power, true));
    m.name = 'pieza propia';
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  if (lights.length) group.add(glows(lights, power));
  if (scene.flakes > 0) group.add(snowfall(scene.flakes));
  return {
    kit, stage, keep, group, lamps: pools, board: { x: plank[1], y: plank[2], turn: plank[3], size: plank[4] ?? 1 },
    update: (_, beat) => {
      sails.forEach((s) => (s.mesh.rotation.z = -millTurn(s.every, beat)));
      moving.forEach((m) => m.update(beat));
    },
  };
}
