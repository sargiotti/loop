import * as THREE from 'three';
import { SHOULDER_W, WALL_T } from '../sim/track';
import type { Track, TrackSample } from '../sim/track';
import { canvasTex, lateralPt, patchHeightFog, rng, tightCurves } from './scenery';
import type { Scenery, SceneryRig } from './scenery';
import { boxesTouch, createSpace } from './kuro-scenery';
import type { Box } from './kuro-scenery';
import { createBahiaSky } from './bahia-sky';
import { createWater } from './bahia-water';
import { roadClock } from './bahia-road';
import { getLand, MARKS, noise2, WATER_Y } from './bahia-land';
import { createFalls, runDown } from './bahia-falls';
import type { Fall } from './bahia-falls';
import { banana, buoy, bush, curveSign, fern, grass, gull, palm, rock, stack, tree } from './bahia-plants';
import { Props } from './bahia-props';
import { createSmoke } from './smoke';
import type { SmokeSource } from './smoke';
import { loadLive } from './live-model';
import { aimSun, setupSunShadow } from './sun-shadow';
import { kartLight } from './toon-light';
import { quality } from './quality';

// Ambientación de Bahía Coral (M-00): pueblo de playa, laguna, selva, ruinas, cornisa del faro y galeón partido. Todo se
// ubica midiendo contra las muestras de la Pista: nada entra al paso ni a la banquina.

const HAZE = 0xbfeaf5;
const EDGE = SHOULDER_W + WALL_T; // del asfalto a la cara exterior del muro
const low = quality.level === 'low';
const MODELS = ['house_a', 'house_b', 'hut', 'lounge', 'boards', 'torch', 'barrels', 'arch', 'column', 'column_b', 'gate', 'temple', 'idol', 'bow', 'stern', 'lighthouse', 'boat', 'dolphin'] as const;
type Model = (typeof MODELS)[number];
// Planta (ancho del frente, fondo) y alto de cada modelo, en m.
const SIZE: Record<Model, [number, number, number]> = {
  house_a: [7.6, 8.4, 8], house_b: [9.4, 7.6, 10], hut: [7.8, 7.2, 5.8], lounge: [5.2, 4.4, 3.5], boards: [3.6, 1.2, 3.2], torch: [0.6, 0.6, 4], barrels: [2.8, 2.6, 1.6],
  arch: [27, 2, 11], column: [2.7, 2.7, 9], column_b: [4.6, 3, 5], gate: [33, 4.4, 18], temple: [34, 36, 36], idol: [7.2, 6.8, 7.4], bow: [15, 30, 27], stern: [15, 28, 26], lighthouse: [10.6, 10.6, 30], boat: [2.8, 7, 8], dolphin: [1.8, 3, 1],
};
const PASTEL = [0xffffff, 0xffe08a, 0xffb59e, 0x9fe3dc, 0xffd3b0, 0xc6e89a];

// Alero de roca sobre la calzada: un perfil en C que sigue las muestras, con la pared del lado de adentro. `outer`: lado abierto.
function overhang(samples: TrackSample[], outer: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const tones = [new THREE.Color(0xc9a878), new THREE.Color(0xb08a60), new THREE.Color(0x4a9434)];
  const rings = samples.filter((_, i) => i % 2 === 0).map((sm, i, all) => {
    const o = sm.w / 2 + EDGE;
    const end = Math.min(i, all.length - 1 - i); // en las bocas el alero es más corto
    const k = Math.min(1, 0.55 + end * 0.12);
    const j = (q: number, a: number): number => (noise2(sm.s * 0.16 + q * 7.3, q * 3.1) - 0.5) * 2 * a;
    const prof: [number, number][] = [[-o - 6, -5], [-o - 8 + j(1, 1), 6 + j(2, 1.5)], [-o - 4 + j(3, 1), 12.4 * k + 1 + j(4, 1)], [j(5, 1), 13.6 * k + j(6, 1.2)], [(o + 1.5) * k, 12.4 * k + j(7, 0.8)], [(o + 4.2) * k + j(8, 0.5), 10.8 * k + 0.6], [(o + 3.4) * k, 9.3 + j(9, 0.4)], [o * 0.35, 9.4 + j(10, 0.5)], [-o * 0.55, 8.6 + j(11, 0.4)], [-o - 0.5, 5.4], [-o - 0.9, -4]];
    return prof.map(([lat, h]) => { const [x, z] = lateralPt(sm, lat * outer); return new THREE.Vector3(x, sm.y + h, z); });
  });
  const n = rings[0].length;
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, t: number): void => {
    for (const p of [a, b, c]) { pos.push(p.x, p.y, p.z); col.push(tones[t].r, tones[t].g, tones[t].b); }
  };
  for (let i = 1; i < rings.length; i++) for (let q = 0; q < n; q++) {
    const [a, b, c, d] = [rings[i - 1][q], rings[i - 1][(q + 1) % n], rings[i][(q + 1) % n], rings[i][q]];
    const t = q >= 1 && q <= 3 ? 2 : q % 2;
    if (outer > 0) { tri(a, c, b, t); tri(a, d, c, t); } else { tri(a, b, c, t); tri(a, c, d, t); }
  }
  for (const [ring, flip] of [[rings[0], false], [rings[rings.length - 1], true]] as const) {
    const flat = ring.map((p, q) => new THREE.Vector2(q === 0 ? -20 : 0, p.y).setX(Math.hypot(p.x - ring[6].x, p.z - ring[6].z) * -1));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, [])) (flip !== outer > 0 ? tri(ring[a], ring[b], ring[c], 1) : tri(ring[a], ring[c], ring[b], 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('live', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  g.computeVertexNormals();
  return g;
}

export async function createBahiaScenery(track: Track, rig: SceneryRig, onPiece?: (k: number) => void): Promise<Scenery> {
  patchHeightFog();
  const { scene, ambient, hemi, sun, rim, renderer } = rig;
  let loaded = 0;
  const geos = await Promise.all(MODELS.map((m) => loadLive(`bahia/${m}`).finally(() => onPiece?.(++loaded / MODELS.length))));
  const group = new THREE.Group();
  const clock = { value: 0 };
  const haze = new THREE.Color(HAZE);
  const toSun = new THREE.Vector3(0.52, 0.62, -0.42).normalize();
  const sky = createBahiaSky(toSun, haze);
  const water = createWater(track, toSun, haze);
  group.add(sky.mesh, water.mesh);
  scene.fog = new THREE.Fog(haze, 160, 1100);
  scene.background = haze.clone();
  // Mediodía: sol alto apenas cálido, relleno celeste del cielo y rebote dorado de la arena.
  ambient.color.set(0xdff4ff);
  ambient.intensity = 0.5;
  hemi.color.set(0x9fdcff);
  hemi.groundColor.set(0xf2cf90);
  hemi.intensity = 1.25;
  sun.color.set(0xfff1cf);
  sun.intensity = 2.7;
  rim.color.set(0x8fe6ff);
  rim.intensity = 0.5;
  kartLight.rim.value.set(0.55, 0.75, 0.85);
  setupSunShadow(sun, renderer);
  scene.add(sun.target);

  // ---- piezas ---------------------------------------------------------------------------------------------
  const main = track.branches[0];
  const land = getLand(track);
  const space = createSpace(track);
  const r = rng(2077);
  const props = new Props(clock);
  const taken: Box[] = [];
  const at = (s: number): TrackSample => main.samples[((Math.round((s / main.length) * main.samples.length) % main.samples.length) + main.samples.length) % main.samples.length];
  const own: { dispose(): void }[] = [];
  const mine = <T extends THREE.BufferGeometry>(g: T): T => (own.push(g), g);

  const still: Partial<Record<Model, Partial<Parameters<Props['define']>[2]>>> = {
    boat: { kind: 'float', maxD: 420, double: true, span: 400 }, bow: { kind: 'sail', maxD: 900 }, stern: { kind: 'sail', maxD: 900 }, temple: { maxD: 1200 }, lighthouse: { maxD: 1200 },
    lounge: { maxD: 200 }, boards: { maxD: 160 }, torch: { maxD: 170, span: 200 }, barrels: { maxD: 120, span: 200 }, column: { maxD: 190, span: 130 }, column_b: { maxD: 160, span: 200 }, hut: { maxD: 200, span: 130 }, house_a: { span: 260, maxD: 420 }, house_b: { span: 260, maxD: 420 }, idol: { maxD: 260, span: 200 },
  };
  MODELS.forEach((m, i) => m !== 'dolphin' && props.define(m, geos[i], { kind: 'still', maxD: 600, shadow: true, ...still[m] }));
  const PALMS: [number, number][] = [[8, 1.2], [11.5, 3.2]];
  PALMS.forEach(([h, lean], i) => {
    const p = palm(11 + i * 7, h, lean);
    props.define(`palm${i}`, mine(low ? p.far : p.near), { kind: 'palm', maxD: 700, far: low ? undefined : mine(p.far), farD: 45, span: 170, shadow: true, double: true });
  });
  for (let i = 0; i < 2; i++) {

    props.define(`flower${i}`, mine(bush(21 + i * 5, i ? 0xffc23a : 0xff4f7a)), { kind: 'palm', maxD: 150, double: true, span: 170 });
    props.define(`rock${i}`, mine(rock(4 + i * 6)), { kind: 'still', maxD: 200, shadow: true, span: 200 });
    props.define(`stack${i}`, mine(stack(31 + i * 4)), { kind: 'crag', maxD: 1600, span: 900 });
  }
  const treeFar = mine(tree(5, true));
  props.define('tree', low ? treeFar : mine(tree(5)), { kind: 'palm', maxD: 700, shadow: true, span: 200, far: low ? undefined : treeFar, farD: 40 });
  props.define('crown', mine(palm(3, 6, 0.6).far), { kind: 'palm', maxD: 1200, span: 900, double: true }); // las de los peñones
  props.define('bush', mine(bush(3)), { kind: 'palm', maxD: 170, span: 170 });
  props.define('banana', mine(banana(8)), { kind: 'palm', maxD: 130, double: true, shadow: true, span: 170 });
  props.define('fern', mine(fern(9)), { kind: 'palm', maxD: 130, double: true });
  props.define('grass', mine(grass(10)), { kind: 'palm', maxD: 90, double: true });
  props.define('buoy', mine(buoy()), { kind: 'float', maxD: 260, span: 300 });
  props.define('signL', mine(curveSign(1)), { kind: 'still', maxD: 260, shadow: true });
  props.define('signR', mine(curveSign(-1)), { kind: 'still', maxD: 260, shadow: true });

  const yawTo = (dx: number, dz: number): number => Math.atan2(-dx, -dz); // el frente (-Z) mira hacia (dx, dz)
  const flat = (b: Box): [number, number] => { // suelo más bajo y más alto de la planta
    const h = [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) => land.heightAt(b.x + (i * b.w * Math.cos(b.yaw)) / 2 + (j * b.d * Math.sin(b.yaw)) / 2, b.z - (i * b.w * Math.sin(b.yaw)) / 2 + (j * b.d * Math.cos(b.yaw)) / 2));
    return [Math.min(...h), Math.max(...h)];
  };
  // Pone un modelo si hay lugar: lejos de la calzada, en seco (salvo `wet`), sin pisar otra pieza y con el suelo parejo.
  const put = (m: Model, x: number, z: number, yaw: number, o: { scale?: number; tint?: number; wet?: boolean; slope?: number; gap?: number; y?: number } = {}): boolean => {
    const k = o.scale ?? 1;
    const [w, d, h] = SIZE[m];
    const box: Box = { x, z, yaw, w: w * k, d: d * k };
    const [lo, hi] = flat(box);
    if (!o.wet && (lo < WATER_Y + 0.45 || hi - lo > (o.slope ?? 1.6))) return false;
    const y = o.y ?? Math.max(lo + (hi - lo) * 0.25, WATER_Y - 1);
    if (!space.free(box, y, y + h * k, o.gap ?? 0.5) || taken.some((t) => boxesTouch(t, box))) return false;
    taken.push(box);
    props.add(m, x, y, z, yaw, k, o.tint === undefined ? null : new THREE.Color(o.tint));
    return true;
  };
  // Al costado de la Pista: `out` m desde la cara exterior del muro al frente del modelo, mirando a la calzada.
  const beside = (m: Model, s: number, side: number, out: number, o: Parameters<typeof put>[4] & { turn?: number } = {}): boolean => {
    const sm = at(s);
    const [x, z] = lateralPt(sm, side * (sm.w / 2 + EDGE + out + (SIZE[m][1] * (o.scale ?? 1)) / 2));
    return put(m, x, z, yawTo(-side * sm.tz, side * sm.tx) + (o.turn ?? 0), o);
  };
  // Cuevas del cangrejo (stunts.ts) y palos del ancla.
  for (const h of track.hazards) for (const side of [1, -1]) taken.push({ x: h.x + h.tz * side * (h.half + 6), z: h.z - h.tx * side * (h.half + 6), yaw: Math.atan2(h.tx, h.tz), w: 11, d: 9 });

  // ---- hitos ----------------------------------------------------------------------------------------------
  const bellAt = track.hazards.find((h) => h.kind === 'bell');
  if (bellAt) {
    // Las dos mitades del galeón, con el corte hacia la calzada: se pasa por el medio.
    const gap = bellAt.half + EDGE + 4.6;
    const place = (m: 'bow' | 'stern', dir: number): void => {
      const yaw = Math.atan2(0, dir) + Math.PI; // la punta (-Z del modelo) apunta hacia afuera
      props.add(m, bellAt.x, bellAt.y - 1.9, bellAt.z + dir * gap, yaw, 1, null, 0);
      taken.push({ x: bellAt.x, z: bellAt.z + dir * (gap + 14), yaw: 0, w: 17, d: 33 }, { x: bellAt.x - 26, z: bellAt.z + dir * (gap + 4), yaw: 0, w: 46, d: 16 }); // y despejado para verlo llegar
    };
    place('bow', -1);
    place('stern', 1);
  }
  put('lighthouse', -181, -172, yawTo(0, 1), { wet: true, slope: 9, y: land.heightAt(-181, -172) - 1 });
  const TEMPLE: [number, number] = [2, 146];
  put('temple', ...TEMPLE, Math.PI, { wet: true, y: land.heightAt(...TEMPLE) - 1 });
  // Arco de largada, un poco antes de la línea.
  if (props.has('arch')) {
    props.add('arch', 3, 0, 0, yawTo(-1, 0));
    taken.push({ x: 3, z: 12.3, yaw: 0, w: 3, d: 3 }, { x: 3, z: -12.3, yaw: 0, w: 3, d: 3 });
  }

  // ---- cascadas -------------------------------------------------------------------------------------------
  const falls: Fall[] = [];
  const mist: SmokeSource[] = [];
  const cascade = (x: number, z: number, dx: number, dz: number, width: number, max?: number): void => {
    const path = runDown(land, x, z, dx, dz, max);
    if (path.length < 5) return;
    falls.push({ path, width });
    const e = path[path.length - 1];
    const k = 1 / Math.hypot(dx, dz);
    for (const u of [-0.4, 0, 0.4]) mist.push({ x: e.x - dz * k * u * width, y: WATER_Y - 0.2, z: e.z + dx * k * u * width, r: width * 0.13 });
    // Lugar reservado: que nada crezca en el cauce. Y piedras en el borde de arriba.
    for (let i = 0; i < path.length; i += 3) taken.push({ x: path[i].x, z: path[i].z, yaw: Math.atan2(dx, dz), w: width * 1.3, d: 4 });
    for (const u of [-0.62, 0.62]) props.add('rock0', x - dz * k * u * width, path[0].y - 0.3, z + dx * k * u * width, r() * 6, 1.3 + r() * 0.5);
  };
  cascade(26, 122, 0.42, -1, 7, 110); // del cerro del templo a la pileta del pueblo
  // Herradura de la selva: la calzada pasa por detrás de la cascada, bajo un alero de roca. La cortina traslúcida tapa el lado
  // de la laguna y, debajo de la calzada, sigue como cascada hasta el agua.
  const outer = Math.sign(at(760).tx * at(800).tz - at(760).tz * at(800).tx) || 1;
  const cave = overhang(main.samples.filter((sm) => sm.s > 752 && sm.s < 806), outer);
  own.push(cave);
  const roof = Object.assign(new THREE.Mesh(cave, props.material('still', true)), { name: 'overhang' });
  roof.castShadow = roof.receiveShadow = true;
  group.add(roof);
  for (let s = 752; s < 807; s += 6) {
    const sm = at(s);
    const [x, z] = lateralPt(sm, -outer * (sm.w / 2 + EDGE + 5));
    taken.push({ x, z, yaw: Math.atan2(sm.tx, sm.tz), w: 9, d: 8 });
  }
  for (let s = 766; s < 796; s += 5.6) {
    const sm = at(s);
    const lat = outer * (sm.w / 2 + EDGE + 3.6);
    const [x, z] = lateralPt(sm, lat);
    const [dx, dz] = [sm.tz * outer, -sm.tx * outer];
    let path = runDown(land, x, z, dx, dz, 60, sm.y + 10.2, 0.3, true);
    // Contra el banco de arena baja derecho, sin avanzar sobre él.
    const stop = path.findIndex((p) => p.y < sm.y - 3 && space.road(p.x, p.z, 40).d < 1.8);
    if (stop > 0) {
      const p = path[stop - 1];
      path = path.slice(0, stop);
      const ground = land.heightAt(p.x, p.z);
      for (let y = p.y - 0.8; y > ground - 0.6; y -= 0.8) path.push(new THREE.Vector3(p.x, y, p.z));
    }
    const run = (a: THREE.Vector3[]): number => a.reduce((t, p, i) => (i ? t + p.distanceTo(a[i - 1]) : 0), 0);
    const cut = path.findIndex((p) => p.y < sm.y - 1.2);
    if (cut < 2) continue;
    const [from, total] = [run(path.slice(0, cut + 1)), run(path)];
    falls.push({ path: path.slice(0, cut + 1), width: 7, grow: 0, veil: true, total }, { path: path.slice(cut), width: 7.6, grow: 0.15, from, total });
    const e = path[path.length - 1];
    mist.push({ x: e.x, y: Math.max(WATER_Y - 0.2, e.y - 0.5), z: e.z, r: 1.3 });
    for (let i = cut; i < path.length; i += 8) taken.push({ x: path[i].x, z: path[i].z, yaw: Math.atan2(dx, dz), w: 7, d: 3 });
  }
  cascade(-141, 66, -1, 0, 7); // debajo del salto
  cascade(-186, -118, 0.15, 1, 7); // caleta del tobogán

  // ---- pueblo y playa -------------------------------------------------------------------------------------
  let c = 0;
  for (let s = -86; s < 128; s += 11.5) {
    const kind = (['house_a', 'house_b', 'hut', 'house_a', 'hut', 'house_b'] as const)[c % 6];
    beside(kind, s, -1, 2.6 + (c % 3) * 0.8, { tint: kind === 'hut' ? undefined : PASTEL[c % PASTEL.length], slope: 2.6 });
    c++;
  }
  for (let s = -80, i = 0; s < 150; s += 9, i++) beside(i % 5 === 2 ? 'hut' : i % 2 ? 'lounge' : 'boards', s + r() * 3, 1, 1.6 + r() * 1.6, { turn: i % 5 === 2 ? 0 : Math.PI + (r() - 0.5) * 0.5, slope: 2.2 });
  for (let s = 130, i = 0; s < 285; s += 10, i++) for (const side of [1, -1]) beside(i % 4 === 1 ? 'hut' : i % 3 ? 'lounge' : 'boards', s, side, 1.8 + r() * 4, { turn: (r() - 0.5) * 0.7, slope: 2.2 });
  for (let s = -180; s < 300; s += 15) for (const side of [1, -1]) beside('torch', s, side, 0.5);
  for (let s = 484; s < 560; s += 15) for (const side of [1, -1]) beside('torch', s, side, 0.5);
  for (let s = -70; s < 280; s += 23) beside('barrels', s, r() < 0.5 ? 1 : -1, 1.4, { turn: r() * 6 });

  // ---- ruinas ---------------------------------------------------------------------------------------------
  const [e0, e1] = [MARKS.E1[0] - 6, MARKS.E3[1] + 30];
  for (const s of [e0, (e0 + e1) / 2 + 4, e1 + 6]) {
    const sm = at(s);
    if (sm.w / 2 + EDGE > 11) continue;
    props.add('gate', sm.x, sm.y - 0.5, sm.z, yawTo(-sm.tx, -sm.tz));
    for (const side of [1, -1]) {
      const [x, z] = lateralPt(sm, side * 13.6);
      taken.push({ x, z, yaw: Math.atan2(sm.tx, sm.tz), w: 5, d: 5 });
    }
  }
  for (const [s, side] of [[912, -1], [938, 1], [962, -1], [990, 1], [1018, -1], [1064, 1], [1090, -1]] as const) beside('idol', s, side, 1.2, { slope: 5, scale: 0.9 });
  for (let s = e0 - 20, i = 0; s < e1 + 110; s += 9, i++) for (const side of [1, -1]) beside((i + (side > 0 ? 1 : 0)) % 3 ? 'column' : 'column_b', s, side, 1.6 + r(), { slope: 5, turn: r() * 6 });
  for (let s = 1424; s < 1690; s += 21) for (const side of [1, -1]) beside('column_b', s, side, 2.6, { slope: 4, turn: r() * 6 });

  // ---- mar ------------------------------------------------------------------------------------------------
  const wet = (x: number, z: number, d: number): boolean => land.heightAt(x, z) < WATER_Y - d;
  const HULLS = [0xffffff, 0xffd08a, 0x9fe3dc, 0xffb59e];
  const boats: [number, number][] = [[40, -58], [92, -74], [-30, -92], [142, -50], [236, 30], [252, 96], [262, 176], [248, 232], [210, 350], [60, 392], [-40, 300], [-196, 60], [-208, 130], [-300, -60], [-292, -190], [-90, -160], [-60, -60], [196, 196]];
  boats.forEach(([x, z], i) => {
    if (wet(x, z, 0.8)) put('boat', x, z, r() * 6.28, { wet: true, y: WATER_Y - 0.1, scale: 1.1 + r() * 0.5, tint: HULLS[i % 4] });
  });
  for (let s = 0; s < main.length; s += 26) for (const side of [1, -1]) {
    const sm = at(s);
    if (sm.y > 6) continue;
    const [x, z] = lateralPt(sm, side * (sm.w / 2 + 26 + 6 * r()));
    if (wet(x, z, 0.7) && space.free({ x, z, yaw: 0, w: 2, d: 2 }, WATER_Y, 1, 2)) props.add('buoy', x, WATER_Y + 0.1, z, r() * 6);
  }
  // Peñones: x, z, radio, alto. Los altos llevan su propia cascada.
  const STACKS: [number, number, number, number][] = [
    [-20, -190, 26, 62], [70, -260, 34, 88], [-90, -290, 22, 48], [170, -150, 16, 34], [290, -60, 26, 66], [330, 90, 34, 80], [300, 250, 20, 44], [262, 330, 26, 58],
    [120, 440, 30, 72], [-30, 400, 22, 50], [-150, 330, 30, 76], [-240, 190, 20, 46], [-300, 90, 28, 70], [-370, -60, 34, 90], [-340, -230, 24, 56], [-220, -330, 32, 78], [-60, -430, 44, 110], [250, -300, 38, 96],
    [225, 268, 6, 13], [236, 140, 5, 10], [-290, 0, 7, 16], [40, -110, 6, 12], [-176, 110, 7, 17], [96, 372, 7, 15],
  ];
  STACKS.forEach(([x, z, q, h], i) => {
    if (!wet(x, z, 0) || !space.free({ x, z, yaw: 0, w: q * 2.4, d: q * 2.4 }, WATER_Y, h, 6)) return;
    const base = Math.min(-7, land.heightAt(x, z)) - 1;
    props.add(`stack${i % 2}`, x, base, z, r() * 6.28, [q, h - base, q]);
    const n = Math.max(2, Math.round(q / 4));
    for (let k = 0; k < n; k++) {
      const a = r() * 6.28;
      const d = q * 0.42 * Math.sqrt(r());
      props.add('crown', x + Math.cos(a) * d, h + (h - base) * 0.04, z + Math.sin(a) * d, r() * 6.28, q > 12 ? 1.9 : 0.9);
    }
    if (q >= 26) { // hilo de agua hacia la isla
      const a = Math.atan2(60 - z, -x) + (i % 3 - 1) * 0.35;
      const [dx, dz] = [Math.cos(a), Math.sin(a)];
      const path = [0.3, 0.42, 0.5].map((k) => new THREE.Vector3(x + dx * q * k, h + (h - base) * 0.035, z + dz * q * k));
      for (let y = h - 2, d = q * 0.66; y > WATER_Y; y -= 6, d += Math.max(0.2, q * 0.05)) path.push(new THREE.Vector3(x + dx * Math.max(d, q * 1.02 * (1 - 0.4 * (y / h))), y, z + dz * Math.max(d, q * 1.02 * (1 - 0.4 * (y / h)))));
      falls.push({ path, width: q * 0.24, grow: 0.5 });
      const e = path[path.length - 1];
      mist.push({ x: e.x, y: WATER_Y, z: e.z, r: q * 0.13 });
    }
  });

  // ---- carteles de curva ----------------------------------------------------------------------------------
  for (const br of track.branches) for (const { i0, i1, dir } of tightCurves(br)) {
    const ds = br.length / (br.closed ? br.samples.length : br.samples.length - 1);
    const len = (i1 - i0) * ds;
    const n = THREE.MathUtils.clamp(Math.round(len / 18), 3, 5);
    for (let k = 0; k < n; k++) {
      const i = Math.round(i0 - 4 / ds + ((0.75 * len + 4) / ds) * (k / (n - 1)));
      const sm = br.samples[i];
      if (!sm) continue;
      const side = -dir;
      const lat = side * (sm.w / 2 + EDGE + 1.8);
      const [x, z] = lateralPt(sm, lat);
      const y = sm.y - lat * Math.tan(sm.bank) + 0.7;
      const box = { x, z, yaw: Math.atan2(sm.tx, sm.tz), w: 3, d: 3 };
      if (!space.free(box, y - 2, y + 3, 0.1) || taken.some((t) => boxesTouch(t, box))) continue;
      taken.push(box);
      props.add(dir > 0 ? 'signL' : 'signR', x, y, z, yawTo(-sm.tx - side * sm.tz * 0.6, -sm.tz + side * sm.tx * 0.6));
    }
  }

  // ---- vegetación -----------------------------------------------------------------------------------------
  const spots = new Map<string, [number, number, number][]>(); // lo plantado, por celda de 8 m
  const near = (x: number, z: number, q: number): boolean => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [px, pz, pr] of spots.get(`${Math.floor(x / 8) + i},${Math.floor(z / 8) + j}`) ?? []) if (Math.hypot(px - x, pz - z) < q + pr) return true;
    return false;
  };
  // q: radio que ocupa; crown: radio y alturas de la copa, que puede volar sobre la calzada solo bien alto.
  const plant = (name: string, x: number, z: number, q: number, scale: number, height: number, crown = 0, lean = 0, reach = q): boolean => {
    const h = land.heightAt(x, z);
    const box: Box = { x, z, yaw: 0, w: reach * 2, d: reach * 2 };
    if (h < WATER_Y + 0.35 || near(x, z, q) || !space.free(box, h, h + height, 0.35) || taken.some((t) => boxesTouch(t, box))) return false;
    const yaw = r() * 6.28;
    if (crown) {
      const cx = x + Math.cos(yaw) * lean * scale;
      const cz = z - Math.sin(yaw) * lean * scale;
      if (!space.free({ x: cx, z: cz, yaw: 0, w: crown * 2, d: crown * 2 }, h + height * 0.6, h + height + 2, 0)) return false;
    }
    const key = `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
    (spots.get(key) ?? spots.set(key, []).get(key)!).push([x, z, q]);
    props.add(name, x, h - 0.1, z, yaw, scale);
    return true;
  };
  const doPalm = (x: number, z: number): boolean => {
    const i = Math.floor(r() * PALMS.length);
    const k = 0.85 + r() * 0.35;
    return plant(`palm${i}`, x, z, 2.1, k, PALMS[i][0] * k, 3.6 * k, PALMS[i][1]);
  };
  const two = (n: string): string => n + (r() < 0.5 ? 0 : 1);
  const doGreen = (x: number, z: number, mix: number[]): boolean => {
    let u = r() * mix.reduce((a, b) => a + b, 0);
    const k = 0.8 + r() * 0.6;
    const pick = mix.findIndex((w) => (u -= w) < 0);
    switch (pick) {
      case 0: return doPalm(x, z);
      case 1: return plant('tree', x, z, 1.5, k, 8 * k, 3.4 * k);
      case 2: return plant('banana', x, z, 1.7, k, 3.6 * k, 0, 0, 3.4 * k);
      case 3: return plant('bush', x, z, 1.2 * k, k, 1.6 * k);
      case 4: return plant(two('flower'), x, z, 1.2 * k, k * 0.9, 1.6 * k);
      case 5: return plant('fern', x, z, 1.0, k, 1.4 * k, 0, 0, 2 * k);
      case 6: return plant('grass', x, z, 0.4, k * 1.2, 1.2, 0, 0, 1.1 * k);
      default: return plant(two('rock'), x, z, 1.1 * k, k, 1.2 * k);
    }
  };
  //                 palmera árbol platanera arbusto flor helecho pasto piedra
  const JUNGLE = [2, 2.4, 3, 1.5, 1, 2.6, 0.6, 0.5];
  const TOWN = [3, 0.3, 0.8, 1.2, 1.8, 0.6, 1.4, 0.3];
  const RUIN = [1, 0.8, 0.8, 1.6, 0.9, 1.8, 2, 1.2];
  const CLIFF = [1.4, 0.5, 0.2, 1.8, 1.5, 0.6, 3, 1];
  const SAND = [3, 0, 0, 0.15, 0.2, 0, 2.2, 0.7];
  const mixAt = (s: number): number[] => (s > MARKS.T2[0] && s < MARKS.W2[0] ? JUNGLE : s >= MARKS.W2[0] && s < MARKS.PRE[0] ? RUIN : s >= MARKS.PRE[0] && s < MARKS.T5[0] ? CLIFF : TOWN);
  for (let i = 0; i < (low ? 2600 : 5200); i++) {
    const s = r() * main.length;
    const sm = at(s);
    const side = r() < 0.5 ? 1 : -1;
    const [x, z] = lateralPt(sm, side * (sm.w / 2 + EDGE + 0.8 + 42 * r() ** 2.1));
    const h = land.heightAt(x, z);
    if (Math.abs(h - land.heightAt(x + 1.5, z)) + Math.abs(h - land.heightAt(x, z + 1.5)) > 2.4) continue;
    doGreen(x, z, h < 0.75 + 1.2 * (noise2(x * 0.09, z * 0.09) - 0.5) ? SAND : mixAt(s));
  }
  // El monte, lejos de la calzada: copas y palmeras más grandes.
  for (let i = 0; i < (low ? 260 : 620); i++) {
    const [x, z] = i % 6 ? [-122 + 270 * r(), 28 + 290 * r()] : [-226 + 90 * r(), -214 + 130 * r()];
    const h = land.heightAt(x, z);
    if (h < 1.5 || Math.abs(h - land.heightAt(x + 2, z)) + Math.abs(h - land.heightAt(x, z + 2)) > 3.5) continue;
    if (r() < 0.32) doPalm(x, z);
    else plant('tree', x, z, 2.2, 1.1 + r() * 0.7, 10, 4.5);
  }

  props.build();
  group.add(props.group);
  const cascades = createFalls(falls, haze, clock);
  group.add(cascades.group);
  const spray = createSmoke(mist, { rise: [1.2, 5.5, 0.7], dark: [0.62, 0.9, 0.96], light: [1, 1, 1], alpha: 0.8 });
  group.add(spray.mesh);

  // Cartel del arco.
  const title = canvasTex(1024, (g, n) => {
    g.fillStyle = '#0f8f9c';
    g.fillRect(0, 0, n, n);
    g.save();
    g.scale(1, 4); // la textura es cuadrada y el tablero, 4 a 1
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 150px "Arial Black", Impact, sans-serif';
    g.lineJoin = 'round';
    g.lineWidth = 26;
    g.strokeStyle = '#06313f';
    g.strokeText('BAHÍA CORAL', n / 2, 136, n - 70);
    g.fillStyle = '#fff3d2';
    g.fillText('BAHÍA CORAL', n / 2, 136, n - 70);
    g.fillStyle = '#ff6a4d';
    g.beginPath();
    g.rect(0, 150, n, 120);
    g.clip();
    g.fillText('BAHÍA CORAL', n / 2, 136, n - 70);
    g.restore();
  });
  title.anisotropy = 8;
  own.push(title);
  const board = Object.assign(new THREE.Mesh(mine(new THREE.PlaneGeometry(12.9, 2.7)), new THREE.MeshBasicMaterial({ map: title })), { name: 'title' });
  board.position.set(3 - 0.68, 8.0, 0);
  board.rotation.y = -Math.PI / 2;
  group.add(board);

  // ---- bichos ---------------------------------------------------------------------------------------------
  const GULLS = low ? 8 : 18;
  const gulls = new THREE.InstancedMesh(mine(gull()), props.material('gull', true), GULLS);
  gulls.name = 'gull';
  gulls.frustumCulled = false;
  const flock = Array.from({ length: GULLS }, (_, i) => {
    const [x, z] = ([[20, -40], [190, 60], [205, 200], [-158, -40], [-200, -60], [-110, 0]] as const)[i % 6];
    return { x: x + r() * 20, z: z + r() * 20, y: 34 + r() * 14, q: 14 + r() * 22, w: (0.18 + r() * 0.14) * (i % 2 ? 1 : -1), a: r() * 6.28 };
  });
  const dolphinGeo = geos[MODELS.indexOf('dolphin')];
  const PODS: [number, number, number][] = [[195, 176, 0.3], [199, 214, -0.2], [30, -36, 1.4], [84, -38, 1.7], [232, 80, 0.1], [-176, -40, 1.2]]; // x, z, rumbo
  const pods = PODS.filter(([x, z]) => wet(x, z, 1));
  const dolphins = dolphinGeo && pods.length ? new THREE.InstancedMesh(dolphinGeo, props.material('still', false), pods.length * 2) : null;
  if (dolphins) {
    dolphins.frustumCulled = false;
    dolphins.castShadow = true;
    group.add(dolphins);
  }
  group.add(gulls);
  const M = new THREE.Matrix4();
  const P = new THREE.Vector3();
  const Q = new THREE.Quaternion();
  const E = new THREE.Euler(0, 0, 0, 'YXZ');
  const K = new THREE.Vector3();
  const animals = (t: number): void => {
    flock.forEach((f, i) => {
      const a = f.a + t * f.w;
      const d = Math.sign(f.w);
      E.set(0, Math.atan2(Math.sin(a) * d, -Math.cos(a) * d), 0.3 * d);
      M.compose(P.set(f.x + Math.cos(a) * f.q, f.y + 1.6 * Math.sin(t * 0.5 + f.a), f.z + Math.sin(a) * f.q), Q.setFromEuler(E), K.setScalar(1.25));
      gulls.setMatrixAt(i, M);
    });
    gulls.instanceMatrix.needsUpdate = true;
    if (!dolphins) return;
    // Saltos en arco, de a dos, con unos segundos de pausa bajo el agua.
    for (let i = 0; i < pods.length * 2; i++) {
      const [x, z, yaw] = pods[i >> 1];
      const T = 4.6;
      const u = ((t + i * 1.9 + (i % 2) * 0.45 - (i >> 1) * 0.35) % T) / 1.5;
      const on = u < 1;
      const v = on ? u * 2 - 1 : 0;
      const [dx, dz] = [-Math.sin(yaw), -Math.cos(yaw)];
      const off = (i % 2) * 2.6;
      E.set(-v * 1.05, yaw, 0);
      M.compose(P.set(x + dx * v * 5 - dz * off, WATER_Y - 1.6 + 5.2 * (1 - v * v), z + dz * v * 5 + dx * off), Q.setFromEuler(E), K.setScalar(on ? 1.5 : 0));
      dolphins.setMatrixAt(i, M);
    }
    dolphins.instanceMatrix.needsUpdate = true;
  };
  animals(0);

  let frame = 0;
  return {
    group,
    update(dt, fx, fy, fz): void {
      clock.value += dt;
      roadClock.value = clock.value;
      sky.update(clock.value, fx, fz);
      water.update(clock.value);
      spray.update(clock.value);
      props.update(fx, fz, frame++ < 3);
      animals(clock.value);
      aimSun(sun, toSun, fx, fy, fz);
      rim.target.position.set(fx, fy, fz);
      rim.position.set(fx - 60, fy + 30, fz + 60);
      rim.target.updateMatrixWorld();
    },
    dispose(): void {
      scene.fog = null;
      scene.remove(sun.target);
      sun.castShadow = false;
      renderer.shadowMap.enabled = false;
      ambient.color.set(0xffffff);
      ambient.intensity = 0.6;
      hemi.intensity = rim.intensity = 0;
      sun.color.set(0xffffff);
      sun.intensity = 1.2;
      sun.position.set(5, 10, 7);
      gulls.dispose();
      dolphins?.dispose();
      props.dispose();
      cascades.dispose();
      cascades.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      for (const m of [sky.mesh, spray.mesh, board, ...(water.mesh.children as THREE.Mesh[])]) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      own.forEach((o) => o.dispose());
    },
  };
}
