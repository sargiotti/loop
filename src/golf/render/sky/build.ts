// Arma lo que rodea a un Hoyo de Jardines del Cielo: la isla con su panza de roca, el mar de nubes, las islas vecinas con la ciudad perdida,
// cerezos y selva, cascadas que caen al vacío, el tallo gigante, los aros, el río de nube y algunos bichos escondidos.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { random, shapeField, YARD } from '../../sim/hole';
import { walkerAt } from '../../sim/ball';
import type { Hole, Tree } from '../../sim/hole';
import { assemble, loadKit, model, MOVE, shared, texture } from '../beach/kit';
import type { Kit, Palette, Placed } from '../beach/kit';
import { flowMaterial, ribbon } from '../beach/water';
import type { Around } from '../canyon/build';
import { board, toShots } from '../canyon/backdrop';
import { rim, rims } from '../canyon/cliffs';
import { lit } from '../canyon/features';
import { canyonSky } from '../canyon/sky';
import { trees } from '../canyon/trees';
import { cloudSea } from '../snow/peaks';
import { bridges } from './bridges';
import { banks, heaps } from './clouds';
import type { Puff } from './clouds';
import { crest, floaters, island } from './islands';
import type { Floater } from './islands';
import { day, skyStage, sunLift } from './light';
import { rings } from './rings';
import { skyScene } from './scenes';
import type { SkyScene } from './scenes';
import { stalk } from './stalk';

const low = quality.level === 'low';
const rad = Math.PI / 180;
const PALETTE: Palette = { rough: 0x58b85a, semi: 0x7ecb66, fairway: 0xa6e27c, green: 0xc8f79c, fringe: 0x8ed878, sand: 0xe6c79a, bunker: 0xfffaf0, bed: 0xe6c79a, tee: 0xb2e88c };
const TINTS = { warm: [0xffb6d2, 0xff9cc4, 0xffc9de], cool: [0x7fd05a, 0x5cbc5c, 0xa2da5c] };
let skyKit: Promise<{ garden: Awaited<ReturnType<typeof model>>; kit: Kit & { roca: THREE.Texture }; boat?: THREE.BufferGeometry; wood: THREE.MeshLambertMaterial }> | null = null;
function loadSky(): NonNullable<typeof skyKit> {
  return (skyKit ??= Promise.all([loadKit(), texture('plantas-canon.webp', true, [130, 160, 80, 255]), texture('roca-canon.webp', false, [128, 0, 128, 255]), model('cielo'), model('cielo-jardin')]).then(([kit, leaves, roca, m, garden]) => {
    if (!m || !garden) skyKit = null;
    return {
      garden,
      kit: { ...kit, palette: PALETTE, through: new THREE.Color().setRGB(0.62, 0.5, 0.3, THREE.LinearSRGBColorSpace), leaves, roca, pieces: m?.pieces ?? new Map(), solid: m?.material ?? shared(new THREE.MeshLambertMaterial()) },
      boat: kit.pieces.get('velero'), wood: kit.solid,
    };
  }));
}
const ROOM: Record<string, number> = { cartel: 1.2, columna: 1.8, columna_rota: 3, piedra1: 2.6, piedra2: 2.6, templo: 13, casa: 6, portal: 6, cabeza: 5.5, campana: 9, cubo: 1.8, pajaro: 0.8, zorro: 0.8, fuente: 4.6, maceta: 1.2, topiario: 1.3, muro: 4, coloso: 8.5, dormido: 6, mano: 6, gnomon: 6, nido: 6, serpiente: 9.5 };
type What = NonNullable<NonNullable<SkyScene['isles']>[number][4]>;

export async function sky(hole: Hole): Promise<Around & { flare(): void; trees: Tree[]; road: ((x: number, z: number) => number) | null }> {
  let scene = skyScene(hole.def.id);
  const other = import.meta.env.DEV ? new URLSearchParams(location.search).get('dusk') : null; // para probar otra hora
  if (other) scene = { ...scene, hour: Number(other) };
  const { hour } = scene;
  const stage = skyStage(hour, scene.sun, canyonSky(hour, scene.sun, { tone: day, stars: 0, lift: sunLift(hour) }));
  const [{ kit, garden, boat, wood }, ownModel, arkModel] = await Promise.all([loadSky(), scene.own && model(scene.own.file), scene.ark && model('cielo-arca')]);
  const road = scene.roads ? shapeField(scene.roads) : null;
  const group = new THREE.Group();
  const [placed, planted, mine, far]: Placed[][] = [[], [], [], []];
  const keep: Around['keep'] = [];
  const solid = lit(kit.solid, 0.7, true);
  const { pin } = hole;
  const put = (list: Placed[], piece: string, x: number, z: number, turn: number, size: number, sink: number): void => {
    list.push({ piece, x, z, y: hole.top(x, z) - sink, turn: piece === 'pajaro' ? Math.atan2(pin.x - x, pin.z - z) : turn, size }); // el pajarraco siempre mira para la bandera
    keep.push({ x, z, r: (ROOM[piece] ?? 3) * size });
  };
  const plank = board(hole);
  for (const [piece, x, y, turn, size = 1] of [plank, ...scene.props]) put(garden?.pieces.has(piece) ? planted : placed, piece, x * YARD, -y * YARD, turn * rad, size, piece === 'templo' || piece === 'campana' ? 0.7 : piece === 'cartel' ? 0.04 : 0.2);
  for (const [piece, x, y, turn, size = 1, tilt = 0, high] of scene.own?.at ?? []) {
    put(mine, piece, x * YARD, -y * YARD, turn * rad, size, 0.25);
    const last = mine[mine.length - 1];
    last.tilt = tilt * rad;
    if (high !== undefined) last.y = high;
  }
  for (const b of hole.blocks) keep.push({ x: b.x, z: b.z, r: b.r + 1.5 });

  // ---- Las islas de alrededor: algunas puestas a mano, las demás donde no molestan
  const r = random(hole.def.seed + 61);
  const [cx, cz] = [hole.x0 + hole.nx / 2, hole.z0 + hole.nz / 2];
  const coast = rims(hole, 8).flat();
  const off = (x: number, z: number): number => coast.reduce((d, p) => Math.min(d, Math.hypot(p.x - x, p.z - z)), Infinity);
  const ground = hole.abyss + 26; // la meseta más baja
  const isles: Floater[] = [];
  const kinds: What[] = [];
  const add = (x: number, z: number, rr: number, h: number, what: What): void => {
    isles.push({ x, z, r: rr, h, long: 1 + r() * 0.5, turn: r() * 3, deep: rr * (0.7 + r() * 0.5), hill: rr * (what === 'bosque' ? 0.16 + r() * 0.16 : 0.07) });
    kinds.push(what);
  };
  for (const [x, y, rr, h, what = 'bosque'] of scene.isles ?? []) add(x * YARD, -y * YARD, rr, h, what);
  const clear = (x: number, z: number, room: number): boolean => off(x, z) > room && hole.field('land', x, z) > 0 && isles.every((b) => Math.hypot(b.x - x, b.z - z) > b.r * 1.3 + room);
  for (let tries = 0, n = 0; n < (low ? 6 : 9) && tries < 900; tries++) { // las vecinas: a los costados, más altas o más bajas
    const [x, z, rr] = [cx + (r() - 0.5) * (hole.nx + 260), cz + (r() - 0.55) * (hole.nz + 260), 13 + r() * 18];
    if (!clear(x, z, rr * 1.35 + 12) || toShots(hole, x, z) < rr + 34) continue;
    add(x, z, rr, ground - 16 + r() * 52, (['bosque', 'bosque', 'templo', 'portal', 'cabeza'] as const)[Math.floor(r() * 5)]);
    n++;
  }
  for (let i = 0, n = low ? 11 : 18; i < n; i++) { // y las del horizonte
    const a = (i / n) * 6.283 + (r() - 0.5) * 0.25;
    const d = (i % 2 ? 400 : 640) + r() * 200 + Math.max(hole.nx, hole.nz) * 0.4;
    const rr = 34 + r() * 60;
    add(cx + Math.sin(a) * d, cz - Math.cos(a) * d, rr, ground - 10 + r() ** 1.6 * 150, r() < 0.32 ? 'ciudad' : 'bosque');
  }
  const grove: Tree[] = [];
  const spills: { x: number; y: number; z: number; dx: number; dz: number; wide: number; long: number }[] = [];
  isles.forEach((b, k) => {
    const face = Math.atan2(cx - b.x, cz - b.z);
    const taken: { x: number; z: number; r: number }[] = [];
    const set = (piece: string, u: number, a: number, size: number, turn = 0): void => {
      const e = rim(b, Math.sin(a), Math.cos(a)) * u;
      const [x, z] = [b.x + Math.sin(a) * e, b.z + Math.cos(a) * e];
      const room = (ROOM[piece] ?? 3) * size;
      if (taken.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + room * 0.8)) return;
      far.push({ piece, x, z, y: crest(b, x, z) - 0.08 * room - 0.2, turn: face + turn, size });
      taken.push({ x, z, r: room });
    };
    const s = b.r / 30;
    const what = kinds[k];
    if (what === 'ciudad') {
      set('templo', 0, 0, 1.15 * s);
      for (let i = 0, a = face; i < (low ? 6 : 10); i++, a += 0.62) set('casa', 0.58 + 0.16 * (i % 2), a, (0.75 + 0.35 * r()) * Math.max(0.8, s), (r() - 0.5) * 0.7);
    } else if (what === 'templo') {
      set('templo', 0.1, face + 3.1, 0.95 * s);
      for (const a of [-0.7, 0.7]) set(r() < 0.5 ? 'columna' : 'columna_rota', 0.72, face + a, 1.1);
    } else if (what === 'campana') set('campana', 0, 0, 1.2 * s);
    else if (what === 'cabeza') set('cabeza', 0.2, face, 1.5 * s, 0.35);
    else if (what === 'portal') {
      set('portal', 0.2, face, 1.1 * s, 0.3);
      set('columna_rota', 0.7, face + 1.2, 1.2);
    } else for (let i = 0; i < 2; i++) set(['columna', 'columna_rota', 'casa'][Math.floor(r() * 3)], 0.6, face + (r() - 0.5) * 2, 1);
    const away = Math.hypot(b.x - cx, b.z - cz);
    for (let i = 0, n = Math.round((away > 420 ? 4 : 7) * Math.min(2, s) * (what === 'bosque' ? 1.5 : 1) * (low ? 0.5 : 1)); i < n; i++) {
      const a = r() * 6.283;
      const e = rim(b, Math.sin(a), Math.cos(a)) * (0.35 + 0.5 * r());
      const [x, z] = [b.x + Math.sin(a) * e, b.z + Math.cos(a) * e];
      if (taken.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 2)) continue;
      const big = away > 420 ? 1.7 : 1;
      grove.push({ x, z, y: crest(b, x, z) - 0.4, h: (6 + r() * 4) * big, r: (3.2 + r() * 1.6) * big, turn: r() * 6.283 });
    }
    if (r() < (away > 420 ? 0.3 : 0.55)) {
      const a = face + (r() - 0.5) * 1.8;
      const e = rim(b, Math.sin(a), Math.cos(a));
      spills.push({ x: b.x + Math.sin(a) * e, y: b.h, z: b.z + Math.cos(a) * e, dx: Math.sin(a), dz: Math.cos(a), wide: 1.6 + b.r * 0.05, long: 26 + b.r * 0.9 });
    }
  });
  // Pedazos sueltos que flotan entre las islas
  for (let tries = 0, n = 0; n < (low ? 8 : 18) && tries < 1200; tries++) {
    const [x, z, size] = [cx + (r() - 0.5) * (hole.nx + 300), cz + (r() - 0.55) * (hole.nz + 300), 0.35 + r() * 0.8];
    if (!clear(x, z, 9 * size + 4) || toShots(hole, x, z) < 28) continue;
    far.push({ piece: 'pedazo', x, z, y: ground - 14 + r() * 40, turn: r() * 6.283, size });
    n++;
  }

  // ---- Cascadas: el agua se deshace antes de llegar a las nubes
  for (const [x, y, turn, wide] of scene.falls ?? []) {
    const [dx, dz] = [Math.sin(turn * rad), -Math.cos(turn * rad)];
    let [px, pz] = [x * YARD, -y * YARD];
    for (let k = 0; k < 60 && hole.field('land', px, pz) < 0; k++) [px, pz] = [px + dx, pz + dz];
    spills.push({ x: px, y: hole.base(px, pz), z: pz, dx, dz, wide, long: 46 });
  }
  const water = flowMaterial(kit, 11, true);
  for (const f of spills) {
    const pts = [{ x: f.x - f.dx * 2.2, y: f.y + 0.1, z: f.z - f.dz * 2.2, r: f.wide * 0.8 }];
    for (let i = 0; i <= 10; i++) {
      const u = i / 10;
      pts.push({ x: f.x + f.dx * (0.7 + 3.4 * u ** 0.6), y: f.y + 0.06 - f.long * u ** 1.5, z: f.z + f.dz * (0.7 + 3.4 * u ** 0.6), r: f.wide * (0.9 + 0.35 * u) });
    }
    const g = ribbon(pts);
    g.setAttribute('sea', new THREE.Float32BufferAttribute(pts.flatMap((_, i) => Array<number>(2).fill(-34 + 48 * Math.max(0, (i - 1) / 10))), 1));
    const m = new THREE.Mesh(g, water);
    m.userData.noInk = true;
    m.renderOrder = 2;
    m.name = 'cascada';
    group.add(m);
  }

  // ---- Nubes
  const sea = cloudSea(hole, kit, hour, { lit: day('seaLit', hour), dark: day('seaDark', hour), fog: day('low', hour).lerp(day('horizon', hour), 0.6), cut: 0.17 });
  sea.position.y = hole.abyss - 12;
  const puffs: Puff[] = [];
  for (const b of isles) if (r() < 0.75) for (let i = 0; i < 2; i++) {
    const a = r() * 6.283;
    puffs.push({ x: b.x + Math.sin(a) * b.r * 0.8, z: b.z + Math.cos(a) * b.r * 0.8, y: b.h - 9 - b.deep * (0.3 + 0.4 * r()), size: b.r * (0.4 + 0.3 * r()), turn: r() * 6.283, long: 1.3 });
  }
  for (let tries = 0, n = 0; n < (low ? 10 : 22) && tries < 900; tries++) {
    const [x, z, size] = [cx + (r() - 0.5) * (hole.nx + 480), cz + (r() - 0.55) * (hole.nz + 480), 12 + r() * 24];
    if (off(x, z) < size + 6 || (hole.field('land', x, z) < 0) || toShots(hole, x, z) < 24) continue;
    puffs.push({ x, z, y: ground - 24 + r() * 14 - size * 0.2, size, turn: r() * 6.283, long: 1.35 });
    n++;
  }
  coast.forEach((p, i) => { // y algunas pegadas a la panza de la isla
    if (i % (low ? 9 : 5)) return;
    const size = 7 + r() * 9;
    puffs.push({ x: p.x, z: p.z, y: hole.base(p.x, p.z) - 14 - r() * 9 - size * 0.5, size, turn: r() * 6.283, long: 1.4 });
  });
  const spans = bridges(hole, kit);
  group.add(island(hole, kit.roca), floaters(isles, kit.roca, hole.def.seed + 5), sea, heaps([...puffs, ...spans.belly], hour), spans.group);
  const edge = banks(hole, hour, spans.edge);
  if (edge) group.add(edge);
  if (scene.stalk) group.add(stalk({ x: scene.stalk[0] * YARD, z: -scene.stalk[1] * YARD, r: scene.stalk[2], from: hole.abyss - 30, to: ground + 420 }, hole.def.seed));
  group.add(...trees(kit, hole.trees, hole.def.seed, scene.pink, TINTS), ...trees(kit, grove, hole.def.seed + 40, scene.pink * 0.7, TINTS));

  // Arboledas en las orillas anchas, lejos de donde se juega
  const woods: Tree[] = [];
  const up = { x: 0, y: 1, z: 0 };
  const roomy = (x: number, z: number, wide: number): boolean => {
    const land = hole.field('land', x, z);
    return land < -3.5 && hole.field('fairway', x, z) > 8 + wide && hole.field('green', x, z) > 12 + wide && hole.field('path', x, z) > 6 && hole.field('bunker', x, z) > 5 && toShots(hole, x, z) > 13 + wide &&
      Math.hypot(x - hole.tee.x, z - hole.tee.z) > 17 && hole.normal(x, z, up).y > 0.88 && (!road || road(x, z) > 2.5) && !keep.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 3) && !woods.some((q) => Math.hypot(q.x - x, q.z - z) < 4.2);
  };
  for (let n = 0, tries = 0, many = Math.min(low ? 5 : 11, Math.round((hole.nx * hole.nz) / 11000)); n < many && tries < 1500; tries++) {
    const [x, z] = [hole.x0 + r() * hole.nx, hole.z0 + r() * hole.nz];
    if (!roomy(x, z, 3)) continue;
    n++;
    for (let i = 0; i < 6; i++) {
      const [a, d] = [r() * 6.283, i ? 4 + 5 * r() : 0];
      const [px, pz] = [x + Math.cos(a) * d, z + Math.sin(a) * d];
      if (roomy(px, pz, 0)) woods.push({ x: px, z: pz, y: hole.top(px, pz) - 0.3, h: 5 + r() * 4.5, r: 2.7 + r() * 1.6, turn: r() * 6.283 });
    }
  }
  group.add(...trees(kit, woods, hole.def.seed + 80, scene.pink, TINTS));

  // Piedras y pedazos de ruina sueltos cerca del borde
  for (let n = 0, tries = 0; n < (low ? 7 : 14) && tries < 2500; tries++) {
    const [x, z] = [hole.x0 + r() * hole.nx, hole.z0 + r() * hole.nz];
    const land = hole.field('land', x, z);
    if (land > -1.8 || land < -9 || hole.field('fairway', x, z) < 5 || hole.field('green', x, z) < 7 || hole.field('path', x, z) < 4 || toShots(hole, x, z) < 12 || hole.normal(x, z, { x: 0, y: 1, z: 0 }).y < 0.86 || (road && road(x, z) < 2) || woods.some((q) => Math.hypot(q.x - x, q.z - z) < 3) || keep.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 4)) continue;
    const piece = ['piedra1', 'columna_rota', 'piedra2', 'piedra1'][n % 4];
    put(placed, piece, x, z, r() * 6.283, piece === 'columna_rota' ? 0.6 + r() * 0.3 : 0.4 + r() * 0.4, 0.2);
    n++;
  }
  for (const [pieces, list, mat, name] of [[kit.pieces, placed, solid, 'utileria'], [garden?.pieces ?? new Map(), planted, garden && lit(garden.material, 0.7, true), 'jardín'], [kit.pieces, far, solid, 'ruinas lejanas'], [ownModel?.pieces ?? new Map(), mine, ownModel && lit(ownModel.material, 0.7, true), 'pieza propia']] as const) {
    const g = mat && assemble(pieces, list);
    if (!g) continue;
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    m.castShadow = name !== 'ruinas lejanas';
    m.receiveShadow = true;
    group.add(m);
  }

  // ---- Lo que se mueve
  const hoops = rings(hole, kit, kit.pieces.get('anilla'), lit(kit.solid, 0.7, false));
  group.add(hoops.group);
  const rocks = hole.movers.filter((w) => w.kind === 'islote');
  const chunk = kit.pieces.get('pedazo');
  const drifting = rocks.length && chunk ? new THREE.InstancedMesh(chunk, lit(kit.solid, 0.7, false), rocks.length) : null;
  if (drifting) {
    drifting.frustumCulled = false;
    drifting.castShadow = drifting.receiveShadow = true;
    group.add(drifting);
  }
  const sail = scene.boat && boat ? new THREE.Mesh(boat, wood) : null;
  if (sail) {
    sail.scale.setScalar(2.4);
    group.add(sail);
  }
  const hull = arkModel?.pieces.get('arca');
  const ark = hull ? new THREE.Mesh(hull, lit(arkModel!.material, 0.7, false)) : null;
  if (ark) {
    ark.name = 'arca';
    group.add(ark);
  }
  const wide = Math.max(hole.nx, hole.nz) * 0.5 + 90;
  const o = new THREE.Object3D();
  const at = { x: 0, y: 0, z: 0, ahead: 0 };
  return {
    kit, stage, keep, group, road, trees: woods, board: { x: plank[1], y: plank[2], turn: plank[3], size: plank[4] ?? 1 }, flare: hoops.flare,
    update(t, beat) {
      hoops.update(beat);
      if (drifting) {
        rocks.forEach((w, i) => {
          walkerAt(w, beat, at);
          o.position.set(at.x, at.y + 5.6, at.z); // la pieza tiene el pasto en y = 0 y cuelga para abajo
          o.rotation.y = i * 2.1 + beat * 0.12;
          o.scale.setScalar(0.86);
          o.updateMatrix();
          drifting.setMatrixAt(i, o.matrix);
        });
        drifting.instanceMatrix.needsUpdate = true;
      }
      if (ark) { // da vueltas muy despacio por atrás de la bandera, siempre de proa
        const [ax, ay, high, wideX, wideY] = scene.ark!;
        const a = t * 0.02 * MOVE + 0.6;
        ark.position.set(ax * YARD + Math.sin(a) * wideX * YARD, high + 2.2 * Math.sin(t * 0.3) * MOVE, -ay * YARD + Math.cos(a) * wideY * YARD);
        ark.rotation.set(0.03 * Math.sin(t * 0.37) * MOVE, Math.atan2(Math.cos(a) * wideX, -Math.sin(a) * wideY), 0.04 * Math.sin(t * 0.29) * MOVE);
      }
      if (sail) {
        const a = t * 0.012 * MOVE + hole.def.seed;
        sail.position.set(cx + Math.sin(a) * wide, hole.abyss - 6 + 1.4 * Math.sin(t * 0.5) * MOVE, cz + Math.cos(a) * wide);
        sail.rotation.set(0.05 * Math.sin(t * 0.6) * MOVE, a + Math.PI / 2, 0.06 * Math.sin(t * 0.45) * MOVE);
      }
    },
  };
}
