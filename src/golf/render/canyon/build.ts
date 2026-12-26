// Arma lo que rodea a un Hoyo del cañón: paredes, fondo, mesetas lejanas, árboles, puentes, faroles, globos y la casa de té.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { random, YARD } from '../../sim/hole';
import type { Hole, Tree } from '../../sim/hole';
import { assemble, loadKit, model, shared, texture } from '../beach/kit';
import type { Kit, Palette, Placed } from '../beach/kit';
import { toLine } from '../beach/plants';
import { balloons } from '../beach/wonders';
import type { Stage } from '../stage';
import { backdrop, board, skyBalloons } from './backdrop';
import { buttes, cliffs, rim } from './cliffs';
import type { Butte } from './cliffs';
import { boats, cableway, fallSpot, hoodoos, lit, pennants, railway, waterfall } from './features';
import type { Feature } from './features';
import { canyonFloor, riverBank, riverPath } from './floor';
import { bridge, hang, lanterns, PAPER, rope } from './lanterns';
import type { Lamp, Point } from './lanterns';
import { canyonStage, lampPower } from './light';
import { canyonScene } from './scenes';
import { canyonSky } from './sky';
import { shrubs, trees } from './trees';

const rad = Math.PI / 180;
const PALETTE: Palette = { rough: 0x58a858, semi: 0x74c068, fairway: 0x9cda82, green: 0xbcf0a4, fringe: 0x84cc78, sand: 0xe08a62, bunker: 0xffe6c8, bed: 0xe08a62, tee: 0xa8e08e };
let canyonKit: Promise<Kit & { roca: THREE.Texture }> | null = null;
function loadCanyon(): Promise<Kit & { roca: THREE.Texture }> {
  return (canyonKit ??= Promise.all([loadKit(), texture('plantas-canon.webp', true, [130, 160, 80, 255]), texture('roca-canon.webp', false, [128, 0, 128, 255]), model('canon')]).then(([kit, leaves, roca, m]) => {
    if (!m) canyonKit = null;
    return { ...kit, palette: PALETTE, through: new THREE.Color().setRGB(0.95, 0.55, 0.16, THREE.LinearSRGBColorSpace), leaves, roca, pieces: m?.pieces ?? new Map(), solid: m?.material ?? shared(new THREE.MeshLambertMaterial()) };
  }));
}

export interface Around { kit: Kit; stage: Stage; keep: { x: number; z: number; r: number }[]; group: THREE.Group; board?: { x: number; y: number; turn: number; size: number }; update(t: number, beat: number): void }
const ROOM: Record<string, number> = { cartel: 1.2, casita: 7.5, piedra1: 2.6, piedra2: 2, poste: 0.8, nido: 5, tetera: 3, reloj: 3.2, farolon: 5.5, serpiente: 6 };

export async function canyon(hole: Hole): Promise<Around> {
  const low = quality.level === 'low';
  let scene = canyonScene(hole.def.id);
  const other = import.meta.env.DEV ? new URLSearchParams(location.search).get('dusk') : null; // para probar otra hora
  if (other) scene = { ...scene, dusk: Number(other) };
  const stage = canyonStage(scene.dusk, scene.sun, canyonSky(scene.dusk, scene.sun)); // primero la luz: las sombras pintadas dependen del sol
  const kit = await loadCanyon();
  const own = scene.own ?? (scene.rail ? { file: 'canon-tren', at: [] } : scene.village ? { file: 'canon-pueblo', at: [] } : null);
  const [globos, ownModel] = await Promise.all([model('globos'), own && model(own.file)]);
  const power = lampPower(scene.dusk);
  const glow = scene.dusk * 1.5 + 0.35; // cuánto se notan las ventanas encendidas
  const things: Feature[] = [];
  const group = new THREE.Group();
  const placed: Placed[] = [];
  const mine: Placed[] = []; // las del archivo propio del Hoyo
  const keep: Around['keep'] = [];
  const put = (piece: string, x: number, z: number, turn: number, size: number, sink = 0): void => {
    placed.push({ piece, x, z, y: hole.top(x, z) - sink, turn, size });
    keep.push({ x, z, r: (ROOM[piece] ?? 2) * size });
  };
  const plank = board(hole);
  for (const [piece, x, y, turn, size = 1] of [plank, ...scene.props]) put(piece, x * YARD, -y * YARD, turn * rad, size, piece.startsWith('piedra') ? 0.25 : 0.05);
  for (const [piece, x, y, turn, size = 1] of own?.at ?? []) {
    const [px, pz] = [x * YARD, -y * YARD];
    mine.push({ piece, x: px, z: pz, y: hole.top(px, pz) - 0.15, turn: turn * rad, size });
    keep.push({ x: px, z: pz, r: (ROOM[piece] ?? 3) * size });
  }

  // Guirnaldas: dos sogas cortas o una larga sobre el vacío
  const lamps: Lamp[] = [];
  const ropes: { a: Point; b: Point; sag: number; r?: number }[] = [];
  const post = (x: number, y: number, turn: number): Point => {
    const [px, pz] = [x * YARD, -y * YARD];
    put('poste', px, pz, turn, 1, 0.1);
    return [px, hole.top(px, pz) + 5.2, pz];
  };
  const garland = (a: Point, b: Point, sag: number, g: number): void => {
    ropes.push({ a, b, sag });
    const long = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const n = Math.round(long / (long > 60 ? 4.2 : 2.6));
    for (let i = 1; i < n; i++) {
      const [x, y, z] = hang(a, b, sag, i / n);
      lamps.push({ x, y, z, size: long > 60 ? 1.05 : 0.72, tint: PAPER[(i + g) % PAPER.length] });
    }
  };
  scene.garlands.forEach(([x0, y0, x1, y1, sag = 2], g) => {
    const turn = Math.atan2(x1 - x0, -(y1 - y0)) + Math.PI / 2;
    garland(post(x0, y0, turn), post(x1, y1, turn), sag, g);
  });
  const cloth: { a: Point; b: Point; sag: number }[] = [];
  scene.chains?.forEach(({ at, sag = 2, flags }, g) => {
    const tops = at.map(([x, y], i) => {
      const [p, q] = [at[Math.max(0, i - 1)], at[Math.min(at.length - 1, i + 1)]];
      return post(x, y, Math.atan2(q[0] - p[0], -(q[1] - p[1])) + Math.PI / 2);
    });
    for (let i = 1; i < tops.length; i++) {
      if (flags) {
        ropes.push({ a: tops[i - 1], b: tops[i], sag });
        cloth.push({ a: tops[i - 1], b: tops[i], sag });
      } else garland(tops[i - 1], tops[i], sag, g + i);
    }
  });
  const flagsMesh = pennants(cloth);
  if (flagsMesh) group.add(flagsMesh);
  scene.bridges.forEach(([x0, y0, x1, y1], i) => {
    const at = (x: number, y: number): Point => [x * YARD, hole.top(x * YARD, -y * YARD) + 0.02, -y * YARD];
    const [a, b] = [at(x0, y0), at(x1, y1)];
    const made = bridge(a, b, 0.05 * Math.hypot(a[0] - b[0], a[2] - b[2]), 1.9, i + 3);
    group.add(made.group);
    lamps.push(...made.lamps);
    ropes.push(...made.ropes);
    for (const p of [a, b]) keep.push({ x: p[0], z: p[2], r: 3 });
  });

  // Fondo: mesetas de lejos, y lo que cuelga o sale de ellas
  const tall = backdrop(hole, scene);
  const solidOwn = ownModel ? lit(ownModel.material, glow, false) : null;
  if (scene.rail && ownModel && solidOwn) {
    const via = railway(tall[0], tall[1], scene.rail.high, ownModel.pieces, solidOwn);
    lamps.push(...via.lamps);
    things.push(via);
  }
  if (scene.fall) things.push(waterfall(tall[scene.fall.butte], scene.fall.toward[0] * YARD, -scene.fall.toward[1] * YARD, scene.fall.wide, kit));
  const cabin = kit.pieces.get('cabina');
  if (scene.cable && cabin) {
    const [a, b] = [tall[scene.cable.from], tall[scene.cable.to]];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    const end = (q: Butte, s: number): Point => {
      const d = rim(q, (b.x - a.x) * s, (b.z - a.z) * s) - 6;
      return [q.x + ((b.x - a.x) / l) * s * d, q.h + 8.6, q.z + ((b.z - a.z) / l) * s * d];
    };
    things.push(cableway(end(a, 1), end(b, -1), scene.cable.sag, cabin, lit(kit.solid, glow, false)));
  }
  // El pueblo: casas en el borde de cada terraza, mirando al Hoyo, sin tocar la terraza de más arriba
  const homes = random(hole.def.seed + 83);
  scene.village?.forEach((k) => {
    const [b, next] = [tall[k], tall[k + 1]];
    for (let a = -1.25, i = 0; a < 1.25; i++) {
      const [dx, dz] = [Math.sin(a), Math.cos(a)];
      const e = rim(b, dx, dz);
      const [x, z] = [b.x + dx * (e - 6.5), b.z + dz * (e - 6.5)];
      a += (12.5 + homes() * 3) / e;
      const l = Math.hypot(x - next.x, z - next.z);
      if (l < rim(next, x - next.x, z - next.z) + 11) continue;
      mine.push({ piece: homes() < 0.55 ? 'pueblo1' : 'pueblo2', x, y: b.h - 0.9, z, turn: Math.atan2(dx, dz) + (homes() - 0.5) * 0.3, size: 0.95 + homes() * 0.25 });
      if (i % 2) lamps.push({ x: x + dx * 4.6, y: b.h + 3.4, z: z + dz * 4.6, size: 0.9, tint: PAPER[i % PAPER.length] });
    }
  });
  const rocks = hoodoos(hole, kit.roca, scene.dusk);
  if (rocks) group.add(rocks);
  for (const b of hole.blocks) keep.push({ x: b.x, z: b.z, r: b.r + 2 });
  const clear = (x: number, z: number): number => {
    let d = hole.field('land', x, z);
    for (const b of tall) d = Math.min(d, Math.hypot(x - b.x, z - b.z) - rim(b, x - b.x, z - b.z));
    return d;
  };
  const river = riverPath(hole, clear, scene.fall && fallSpot(tall[scene.fall.butte], scene.fall.toward[0] * YARD, -scene.fall.toward[1] * YARD).foot);
  if (scene.boats && kit.pieces.has('barca')) things.push(boats(river, scene.boats, hole, kit.pieces.get('barca')!, lit(kit.solid, glow, false)));
  for (let i = 0, near = river.filter((q) => q.z > hole.z0 - 60 && q.z < hole.z0 + hole.nz * 0.9); i < (scene.afloat ?? 0); i++) {
    const q = near[Math.floor(((i + 0.5) / scene.afloat!) * near.length)];
    lamps.push({ x: q.x + Math.sin(i * 2.4) * q.r * 0.8, y: 1.9, z: q.z + Math.cos(i * 1.7) * 5, size: 2, tint: PAPER[i % 4] });
  }
  const strings = rope(ropes);
  if (strings) group.add(strings);
  group.add(lanterns(lamps, power));

  // Los que suben: nacen en el fondo del cañón, lejos de la línea de juego
  const r = random(hole.def.seed + 61);
  const rising: Lamp[] = [];
  const [cx, cz] = [hole.x0 + hole.nx / 2, hole.z0 + hole.nz / 2];
  for (let tries = 0; rising.length < (low ? scene.floats * 0.6 : scene.floats) && tries < 900; tries++) {
    const party = scene.floats > 60 && r() < 0.85; // en el último Hoyo salen casi todos de alrededor de la isla y a los costados del camino
    const [along, side] = [r(), (r() < 0.5 ? -1 : 1) * (26 + r() * 95)];
    const [wx, wz] = [hole.pin.x - hole.tee.x, hole.pin.z - hole.tee.z].map((v) => v / Math.hypot(hole.pin.x - hole.tee.x, hole.pin.z - hole.tee.z));
    const reach = 45 + along * Math.hypot(hole.pin.x - hole.tee.x, hole.pin.z - hole.tee.z) * 0.8;
    const [x, z] = party ? (r() < 0.5 ? [hole.pin.x + (r() - 0.42) * 360, hole.pin.z + 190 - r() * 400] : [hole.tee.x + wx * reach - wz * side, hole.tee.z + wz * reach + wx * side]) : [cx + (r() - 0.5) * (hole.nx + 260), cz + (r() - 0.62) * (hole.nz + 300)];
    if (toLine(hole, x, z) < (party ? 26 : 34)) continue;
    rising.push({ x, z, y: 6 + r() * 22, size: (party ? 2.4 : 1.5) + r() * (party ? 1.2 : 0.7), tint: [0xffa040, 0xff7a3c, 0xffc060][Math.floor(r() * 3)] });
  }
  group.add(lanterns(rising, power, { float: true }));

  // Piedras sueltas cerca del borde
  for (let n = 0, tries = 0; n < (low ? 6 : 12) && tries < 2500; tries++) {
    const [x, z] = [hole.x0 + r() * hole.nx, hole.z0 + r() * hole.nz];
    const land = hole.field('land', x, z);
    if (land > -1.6 || land < -7 || hole.field('fairway', x, z) < 5 || hole.field('green', x, z) < 7 || toLine(hole, x, z) < 13 || keep.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 4)) continue;
    put(`piedra${1 + (n % 2)}`, x, z, r() * 6.283, 0.35 + r() * 0.4, 0.2);
    n++;
  }
  for (const [pieces, list, from] of [[kit.pieces, placed, kit.solid], [ownModel?.pieces ?? new Map(), mine, ownModel?.material]] as const) {
    const solid = from && assemble(pieces, list);
    if (!solid) continue;
    const m = new THREE.Mesh(solid, lit(from, glow, true));
    m.name = 'utileria';
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }

  // Terrazas bajas y matas junto al río, para que el fondo no quede pelado
  const open = (x: number, z: number, room: number): boolean => hole.field('land', x, z) > room && riverBank(river, x, z) > room * 0.6 && tall.every((b) => Math.hypot(b.x - x, b.z - z) > b.r * Math.max(1, (b.long ?? 1) * 0.9) + room);
  const steps: Butte[] = [];
  for (let tries = 0; steps.length < (low ? 14 : 30) && tries < 2000; tries++) {
    const [x, z, rr] = [cx + (r() - 0.5) * (hole.nx + 520), cz + (r() - 0.55) * (hole.nz + 640), 9 + r() * 20];
    if (open(x, z, rr + 4) && steps.every((b) => Math.hypot(b.x - x, b.z - z) > b.r + rr)) steps.push({ x, z, r: rr, h: 4 + r() * 9, long: 1 + r() * 0.8, turn: r() * 3 });
  }
  const all = [...tall, ...steps];
  const floor = canyonFloor(hole, kit, kit.roca, scene.dusk, river, all);
  group.add(cliffs(hole, kit.roca, scene.dusk), floor.group, buttes(all, kit.roca, scene.dusk, hole.def.seed + 3));
  const low_: { x: number; y: number; z: number; r: number; turn: number }[] = [];
  for (let tries = 0; low_.length < (low ? 60 : 170) && tries < 4000; tries++) {
    const [x, z] = [cx + (r() - 0.5) * (hole.nx + 420), cz + (r() - 0.55) * (hole.nz + 520)];
    const bank = riverBank(river, x, z);
    if (bank < 4 || hole.field('land', x, z) < 7 || (bank > 40 && r() < 0.7) || all.some((b) => Math.hypot(b.x - x, b.z - z) < b.r * (b.long ?? 1) + 5)) continue;
    low_.push({ x, z, y: floor.height(x, z) - 0.3, r: 1.6 + r() * 2.4, turn: r() * 6.283 });
  }
  // Arboledas sobre las mesetas vecinas, para que no queden peladas
  const grove: Tree[] = [];
  for (const b of tall) {
    if (Math.hypot(b.x - cx, b.z - cz) > 520) continue;
    for (let k = 0, n = low ? 2 : 3 + Math.floor(r() * 4), a = r() * 6.283; k < n; k++) {
      const [u, v] = [(Math.cos(a) * 0.5 + (r() - 0.5) * 0.4) * b.r * (b.long ?? 1), (Math.sin(a) * 0.5 + (r() - 0.5) * 0.4) * b.r];
      const [c, s] = [Math.cos(b.turn ?? 0), Math.sin(b.turn ?? 0)];
      grove.push({ x: b.x + u * c - v * s, z: b.z + u * s + v * c, y: b.h - 0.6, h: 6 + r() * 3, r: 3 + r() * 1.2, turn: r() * 6.283 });
    }
  }
  group.add(...trees(kit, [...hole.trees, ...grove], hole.def.seed), ...shrubs(kit, low_, hole.def.seed));
  if (globos) things.push(balloons({ file: 'globos', x: 0, y: 0, turn: 0, size: 1, sink: 0, kites: skyBalloons(hole, scene, tall) }, globos));
  for (const f of things) group.add(f.group);
  return { kit, stage, keep, group, board: { x: plank[1], y: plank[2], turn: plank[3], size: plank[4] ?? 1 }, update: (t) => things.forEach((f) => f.update?.(t)) };
}
