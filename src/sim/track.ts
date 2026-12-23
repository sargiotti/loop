// Pista como datos: spline Catmull-Rom muestreado a ~1 m. Puro: sin three ni DOM.
// Convención: el lado "+" (izquierda) es el de un Kart que mira en la dirección de la tangente.
// Formato 1: puntos [x, z], ancho fijo, plana. Formato 2: puntos [x, y, z], ancho y peralte por s,
// ramas ("rutas") con saltos, pads de turbo, zonas de Cajas de Ítems y checkpoints.

export interface WidthKey {
  s: number;
  w: number;
}
export interface BankKey {
  s: number;
  deg: number; // + = baja el borde izquierdo
}
export interface RouteData {
  id: string;
  kind?: string;
  from: number; // s de la ruta principal donde se separa
  to: number; // s donde se reúne
  length?: number;
  width: number | WidthKey[];
  bank?: BankKey[];
  botWeight?: number;
  points: number[][]; // [x, y, z]
  gate?: { minSpeed: number };
  jump?: { lipD: number; landing: { from: number; to: number; w: number } };
}
// Qué se dibuja en el borde entre s[0] y s[1] (m de la principal, o de la ruta `route`); lo que no figura lleva muro.
// La pared invisible no cambia. Reglas y dibujo: src/render/road-edges.ts.
export type EdgeStyle = 'wall' | 'curb' | 'rail';
export interface EdgeSpan {
  s: [number, number];
  style: EdgeStyle;
  side?: 'left' | 'right'; // sin esto, los dos
  route?: string;
  firm?: boolean; // hay roca pegada detrás: el cordón no pasa a baranda en lo alto ni en las curvas
}

export interface TrackData {
  name: string;
  width: number | WidthKey[];
  points: number[][]; // [x, z] (formato 1) o [x, y, z] (formato 2)
  format?: number;
  length?: number;
  bank?: BankKey[];
  checkpoints?: { s: number; w?: number }[];
  grid?: { firstRow: number; spacing: number; lateral: number[] };
  itemZones?: { id: string; s: number; lateral: number[]; count: number; risky?: { lateral: number }[] }[];
  landmarks?: { id: string; kind: string; x: number; z: number; r?: number; lateral?: number }[];
  edges?: EdgeSpan[];
  boostPads?: { id: string; route?: string; s: number; lateral: number; len: number; w: number }[];
  routes?: RouteData[];
  // Rampas con truco: ocupan parte del ancho de la principal, de `s` a `s + len`; suben `h` m y terminan a pique.
  ramps?: { id: string; s: number; len: number; lateral: number; w: number; h: number }[];
  // Peligros que cruzan la principal en `s`: se mueven con el reloj de la Carrera (src/sim/hazards.ts).
  hazards?: { id: string; kind: HazardKind; s: number }[];
  // Escalones entre azoteas: en `s` la principal cae `h` m a pique. `points` no los incluye; la caída se absorbe entre fade[0] y fade[1].
  drops?: { s: number; h: number; fade: [number, number] }[];
  // Cauce: cuánto suben los bordes (m) por s; el piso es una U que se puede trepar.
  bowl?: { s: number; h: number }[];
  // Corriente de agua entre s[0] y s[1]: arrastra hacia adelante. `speed` m/s en el hilo, que serpentea `sway` m cada `len` m.
  flows?: { s: [number, number]; speed: number; sway: number; len: number }[];
}

export interface TrackSample {
  x: number;
  y: number; // altura del eje de la Pista
  z: number;
  tx: number; // tangente unitaria (horizontal)
  tz: number;
  s: number; // distancia horizontal acumulada desde la largada de su rama
  w: number; // ancho de la Pista
  bank: number; // rad; + = baja el borde izquierdo
  slope: number; // dy/ds del tramo hacia la muestra siguiente
  bowl?: number; // m que sube el piso en los bordes (cauce); sin esto, plano
  cliff?: boolean; // justo después de esta muestra el suelo cae a pique hasta la siguiente (escalón)
}

export interface BranchZone {
  kind: 'ramp' | 'landing';
  s0: number; // s de la rama
  s1: number;
}

// Una rama es la ruta principal (cerrada) o una ruta B (abierta, de `from` a `to` de la principal).
export interface Branch {
  id: string;
  samples: TrackSample[];
  length: number; // m horizontales
  closed: boolean;
  from: number; // rango en s de la principal que cubre (la principal: 0..length)
  to: number;
  holes: [number, number][]; // tramos de la rama (s de la rama) sin suelo: el foso del salto
  zones: BranchZone[]; // tramos señalizados (rampa, zona de aterrizaje): solo para dibujar
  botWeight: number;
  gateSpeed: number; // m/s mínimos para el salto (0 = sin puerta)
  safeUntil: number; // s de la rama hasta donde sirve como punto de reaparición
}

export interface BoostPad {
  id: string;
  branch: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  len: number;
  w: number;
}

export interface Ramp {
  s0: number; // s de la principal donde empieza a subir
  s1: number; // borde: el suelo cae a pique
  lateral: number;
  w: number;
  h: number; // m en el borde
}
export type HazardKind = 'bell' | 'truck';
export interface Hazard {
  kind: HazardKind;
  s: number;
  x: number; // centro de la Pista en ese s
  y: number;
  z: number;
  tx: number;
  tz: number;
  half: number; // m, semiancho de la Pista
}

export interface Flow {
  s0: number;
  s1: number;
  speed: number;
  sway: number;
  len: number;
}
const FLOW_EDGE = 12; // m en que la corriente toma fuerza
const FLOW_HALF = 3.2; // m, semiancho del hilo rápido

// Lateral del hilo de la corriente en `s`.
export const flowThread = (f: Flow, s: number): number => f.sway * Math.sin(((s - f.s0) / f.len) * 2 * Math.PI);
// Arrastre (m/s, hacia adelante) en un punto de la principal: fuerte en el hilo, un tercio contra las orillas.
export function flowAt(track: Track, s: number, lateral: number): number {
  for (const f of track.flows) {
    if (s < f.s0 || s > f.s1) continue;
    const d = (lateral - flowThread(f, s)) / FLOW_HALF;
    return f.speed * Math.min(1, (s - f.s0) / FLOW_EDGE) * (0.33 + 0.67 * Math.exp(-d * d));
  }
  return 0;
}

export interface ItemSpot {
  x: number;
  y: number;
  z: number;
}

// Separador (isla) entre una ruta B y la principal, desde que sus asfaltos dejan de superponerse hasta que
// cada una tiene su propio muro. Polilínea con semiancho; el kart choca contra ella como contra un muro.
export interface GorePoint {
  x: number;
  z: number;
  y: number;
  hw: number; // semiancho
  ya: number; // altura del borde del asfalto de la principal / de la ruta (para dibujar la isla)
  yb: number;
  ax: number; // borde del lado de la principal (x, z) y de la ruta (para dibujar)
  az: number;
  bx: number;
  bz: number;
}
export interface Gore {
  kind: 'gore' | 'post'; // isla de empalme o poste suelto (brasero): ambos son obstáculos con colisión
  branch: number; // ruta B a la que acompaña
  pts: GorePoint[];
}

export interface Track {
  samples: TrackSample[]; // rama principal (= branches[0].samples)
  length: number;
  width: number; // ancho nominal
  flat: boolean; // sin altura ni peralte (formato 1): el render no inclina los karts
  branches: Branch[];
  checkpoints: number[]; // s de inicio de cada sector, desde 0 (vacío: reparto uniforme)
  pads: BoostPad[];
  flows: Flow[]; // corrientes de agua de la principal
  ramps: Ramp[];
  hazards: Hazard[];
  itemSpots: ItemSpot[] | null; // posiciones de las Cajas (null: por porcentaje de vuelta)
  grid: { firstRow: number; spacing: number; lateral: [number, number]; stagger: number } | null;
  gores: Gore[];
  edges: EdgeSpan[];
}

export const SHOULDER_W = 1.5; // m de banquina entre el borde de la Pista y la cara interior del muro
export const WALL_T = 0.5; // m de espesor del muro visible
export const KART_HALF_W = 0.8; // m: el borde del kart (no su centro) es el que toca el muro
export const WALL_MARGIN = SHOULDER_W + WALL_T; // cara exterior del muro
export const KART_WALL_MARGIN = SHOULDER_W - KART_HALF_W; // el centro del kart llega hasta aquí desde el borde de la Pista
export const LEGACY_WALL_MARGIN = 4; // Pistas formato 1: su .glb conserva el muro viejo (pared del centro del kart y de la Tuerca)
// Distancia del borde de la Pista hasta donde llega el centro del kart / de la Tuerca.
export const kartWallMargin = (t: Track): number => (t.flat ? LEGACY_WALL_MARGIN : KART_WALL_MARGIN);
export const nutWallMargin = (t: Track): number => (t.flat ? LEGACY_WALL_MARGIN : SHOULDER_W);

export interface TrackQuery {
  index: number; // muestra más cercana (de su rama)
  branch: number; // rama a la que pertenece
  lateral: number; // distancia con signo al centro (+ = izquierda)
  s: number; // distancia recorrida de la ruta principal, en [0, length)
  y: number; // altura del suelo en ese punto
  w: number; // ancho de la Pista ahí
  bank: number; // rad
  slope: number; // dy/ds a lo largo
  gx: number; // gradiente del suelo (dy/dx, dy/dz)
  gz: number;
  hole: boolean; // sin suelo (foso)
  ramp: number; // rampa que pisa (índice en track.ramps; -1: ninguna)
}

// La largada es la muestra 0, mirando en la dirección de su tangente.
export const START_INDEX = 0;

const SAMPLE_SPACING = 1;
const DROP_MARK = 9; // m de franja amarilla y negra antes de un escalón
const DENSE_PER_SEGMENT = 200;
const HINT_WINDOW = 20; // muestras a cada lado del hint
const SWITCH_MARGIN = 1; // m: una rama vecina tiene que estar así de más cerca para cambiar de rama
const SWITCH_HEIGHT = 3; // m: diferencia de altura máxima para pasar a otra rama
const FORK_REACH = 40; // m de la principal antes/después de una ruta donde se mira esa ruta

type Vec3 = [number, number, number];

function catmullRom(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]), f(p0[2], p1[2], p2[2], p3[2])];
}

// Interpolación lineal por tramos de una lista [{s, v}] (clamp en los extremos).
function pwl(keys: { s: number; v: number }[], s: number): number {
  if (keys.length === 0) return 0;
  if (s <= keys[0].s) return keys[0].v;
  for (let i = 1; i < keys.length; i++) {
    if (s <= keys[i].s) {
      const a = keys[i - 1];
      const b = keys[i];
      return b.s === a.s ? b.v : a.v + ((b.v - a.v) * (s - a.s)) / (b.s - a.s);
    }
  }
  return keys[keys.length - 1].v;
}

function toVec3(p: number[], planar: boolean): Vec3 {
  return planar ? [p[0], 0, p[1]] : [p[0], p[1], p[2]];
}

// Spline (cerrado o abierto) -> muestras equiespaciadas por longitud horizontal.
function sampleSpline(ctl: Vec3[], closed: boolean): { pos: Vec3[]; length: number; ds: number } {
  const n = ctl.length;
  const dense: Vec3[] = [];
  const segs = closed ? n : n - 1;
  const at = (i: number): Vec3 => {
    if (closed) return ctl[((i % n) + n) % n];
    if (i < 0) return [2 * ctl[0][0] - ctl[1][0], 2 * ctl[0][1] - ctl[1][1], 2 * ctl[0][2] - ctl[1][2]];
    if (i >= n) return [2 * ctl[n - 1][0] - ctl[n - 2][0], 2 * ctl[n - 1][1] - ctl[n - 2][1], 2 * ctl[n - 1][2] - ctl[n - 2][2]];
    return ctl[i];
  };
  for (let k = 0; k < segs; k++) {
    for (let i = 0; i < DENSE_PER_SEGMENT; i++) {
      dense.push(catmullRom(at(k - 1), at(k), at(k + 1), at(k + 2), i / DENSE_PER_SEGMENT));
    }
  }
  dense.push(closed ? dense[0] : ctl[n - 1]); // cierre / último punto

  const cum: number[] = [0];
  for (let i = 1; i < dense.length; i++) {
    const [ax, , az] = dense[i - 1];
    const [bx, , bz] = dense[i];
    cum.push(cum[i - 1] + Math.hypot(bx - ax, bz - az));
  }
  const length = cum[cum.length - 1];

  // Remuestreo por longitud de arco: muestras equiespaciadas.
  const count = Math.max(closed ? 3 : 1, Math.round(length / SAMPLE_SPACING));
  const ds = length / count;
  const total = closed ? count : count + 1;
  const pos: Vec3[] = [];
  let k = 0;
  for (let j = 0; j < total; j++) {
    const a = j * ds;
    while (k < dense.length - 2 && cum[k + 1] < a) k++;
    const span = cum[k + 1] - cum[k];
    const f = span > 0 ? Math.min(1, (a - cum[k]) / span) : 0;
    const [ax, ay, az] = dense[k];
    const [bx, by, bz] = dense[k + 1];
    pos.push([ax + (bx - ax) * f, ay + (by - ay) * f, az + (bz - az) * f]);
  }
  return { pos, length, ds };
}

function makeSamples(
  pos: Vec3[],
  closed: boolean,
  ds: number,
  widthAt: (s: number) => number,
  bankAt: (s: number) => number,
): TrackSample[] {
  const n = pos.length;
  return pos.map(([x, y, z], j) => {
    const p = pos[closed ? (j - 1 + n) % n : Math.max(0, j - 1)];
    const q = pos[closed ? (j + 1) % n : Math.min(n - 1, j + 1)];
    const dx = q[0] - p[0];
    const dz = q[2] - p[2];
    const len = Math.hypot(dx, dz);
    const nx = pos[closed ? (j + 1) % n : Math.min(n - 1, j + 1)];
    const forward = closed || j < n - 1;
    const slope = forward ? (nx[1] - y) / ds : (y - pos[j - 1][1]) / ds;
    const s = j * ds;
    return { x, y, z, tx: dx / len, tz: dz / len, s, w: widthAt(s), bank: bankAt(s), slope };
  });
}

// Baja las muestras que siguen a cada escalón y marca su borde.
function cutDrops(samples: TrackSample[], drops: NonNullable<TrackData['drops']>, scale: number): void {
  if (drops.length === 0) return;
  const y = samples.map((sm) => sm.y);
  for (const d of drops) {
    const at = d.s * scale;
    const [f0, f1] = [d.fade[0] * scale, d.fade[1] * scale];
    const first = samples.findIndex((sm) => sm.s > at);
    for (let i = first; i < samples.length; i++) y[i] -= d.h * Math.max(0, Math.min(1, (f1 - samples[i].s) / (f1 - f0)));
    samples[first - 1].cliff = true;
  }
  const ds = samples[1].s;
  samples.forEach((sm, i) => {
    sm.y = y[i];
    sm.slope = sm.cliff ? 0 : (y[(i + 1) % y.length] - y[i]) / ds;
  });
}

function widthFn(w: number | WidthKey[], scale: number): (s: number) => number {
  if (typeof w === 'number') return () => w;
  const keys = w.map((k) => ({ s: k.s * scale, v: k.w }));
  return (s) => pwl(keys, s);
}
function bankFn(b: BankKey[] | undefined, scale: number): (s: number) => number {
  if (!b || b.length === 0) return () => 0;
  const keys = b.map((k) => ({ s: k.s * scale, v: (k.deg * Math.PI) / 180 }));
  return (s) => pwl(keys, s);
}

// Muestra de una rama en el s de esa rama (el más cercano).
export function branchSampleAt(br: Branch, s: number): number {
  const n = br.samples.length;
  const ds = br.length / (br.closed ? n : n - 1);
  const i = Math.round(s / ds);
  return br.closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i));
}

export function buildTrack(data: TrackData): Track {
  const planar = data.format !== 2;
  const ctl = data.points.map((p) => toVec3(p, planar));
  const main = sampleSpline(ctl, true);
  // Las s del diseño son las del generador; la spline puede diferir en una fracción de metro.
  const sc = data.length && !planar ? main.length / data.length : 1;
  const nominal = typeof data.width === 'number' ? data.width : data.width.reduce((a, k) => a + k.w, 0) / data.width.length;
  const mainSamples = makeSamples(main.pos, true, main.ds, widthFn(data.width, sc), bankFn(data.bank, sc));
  cutDrops(mainSamples, data.drops ?? [], sc);
  if (data.bowl) {
    const keys = data.bowl.map((k) => ({ s: k.s * sc, v: k.h }));
    for (const sm of mainSamples) sm.bowl = pwl(keys, sm.s);
  }
  const branches: Branch[] = [
    {
      id: 'main', samples: mainSamples, length: main.length, closed: true, from: 0, to: main.length,
      holes: [], zones: (data.drops ?? []).map((d) => ({ kind: 'ramp' as const, s0: d.s * sc - DROP_MARK, s1: d.s * sc })), botWeight: 1, gateSpeed: 0, safeUntil: Infinity,
    },
  ];
  for (const r of data.routes ?? []) {
    const sp = sampleSpline(r.points.map((p) => toVec3(p, false)), false);
    const rs = sp.length / (r.length ?? sp.length);
    const lip = r.jump?.lipD ?? 0;
    branches.push({
      id: r.id,
      samples: makeSamples(sp.pos, false, sp.ds, widthFn(r.width, rs), bankFn(r.bank, rs)),
      length: sp.length,
      closed: false,
      from: r.from * sc,
      to: r.to * sc,
      holes: r.jump ? [[lip * rs, r.jump.landing.from * rs]] : [],
      zones: r.jump
        ? [
            { kind: 'ramp', s0: (lip - 16) * rs, s1: lip * rs },
            { kind: 'landing', s0: r.jump.landing.from * rs, s1: r.jump.landing.to * rs },
          ]
        : [],
      botWeight: r.botWeight ?? 0.3,
      gateSpeed: r.gate?.minSpeed ?? 0,
      safeUntil: r.jump ? lip * rs - 60 : Infinity, // reaparece con carrerilla: al principio de la ruta
    });
  }
  const track: Track = {
    samples: mainSamples,
    length: main.length,
    width: nominal,
    flat: planar,
    branches,
    checkpoints: [],
    pads: [],
    ramps: [],
    flows: (data.flows ?? []).map((f) => ({ s0: f.s[0] * sc, s1: f.s[1] * sc, speed: f.speed, sway: f.sway, len: f.len })),
    hazards: [],
    itemSpots: null,
    grid: null,
    gores: [],
    edges: data.edges ?? [],
  };
  if (planar) return track;

  track.checkpoints = (data.checkpoints ?? []).map((c) => c.s * sc).sort((a, b) => a - b);
  if (track.checkpoints.length < 2 || track.checkpoints[0] !== 0) track.checkpoints = [];
  if (data.grid) {
    const l = data.grid.lateral;
    track.grid = { firstRow: data.grid.firstRow, spacing: data.grid.spacing, lateral: [l[0], l[1]], stagger: 4 };
  }
  matchJunctionBanks(branches);
  track.gores = buildGores(track);
  // Brasero de la Galería: un poste con colisión de radio `r`, corrido `lateral` m del eje de la ruta (+ = izquierda).
  for (const lm of data.landmarks ?? []) {
    if (lm.kind !== 'brazier') continue;
    let best: { bi: number; i: number; d: number } | null = null;
    branches.forEach((br, bi) => br.samples.forEach((sm, i) => {
      const d = Math.hypot(sm.x - lm.x, sm.z - lm.z);
      if (!best || d < best.d) best = { bi, i, d };
    }));
    if (!best) continue;
    const { bi, i } = best as { bi: number; i: number; d: number };
    const sm = branches[bi].samples[i];
    const lat = lm.lateral ?? 0;
    const x = sm.x + sm.tz * lat;
    const z = sm.z - sm.tx * lat;
    const y = sm.y - lat * Math.tan(sm.bank);
    track.gores.push({ kind: 'post', branch: bi, pts: [{ x, z, y, hw: lm.r ?? 1.1, ya: y, yb: y, ax: x, az: z, bx: x, bz: z }] });
  }
  const surfaceY = (br: Branch, i: number, lateral: number): number => br.samples[i].y - lateral * Math.tan(br.samples[i].bank);
  for (const p of data.boostPads ?? []) {
    const bi = p.route ? branches.findIndex((b) => b.id === p.route) : 0;
    if (bi < 0) continue;
    const br = branches[bi];
    const i = branchSampleAt(br, bi === 0 ? p.s * sc : p.s);
    const sm = br.samples[i];
    track.pads.push({
      id: p.id, branch: bi,
      x: sm.x + sm.tz * p.lateral, z: sm.z - sm.tx * p.lateral, y: surfaceY(br, i, p.lateral),
      tx: sm.tx, tz: sm.tz, len: p.len, w: p.w,
    });
  }
  for (const r of data.ramps ?? []) track.ramps.push({ s0: r.s * sc, s1: (r.s + r.len) * sc, lateral: r.lateral, w: r.w, h: r.h });
  for (const h of data.hazards ?? []) {
    const sm = mainSamples[branchSampleAt(branches[0], h.s * sc)];
    track.hazards.push({ kind: h.kind, s: sm.s, x: sm.x, y: sm.y, z: sm.z, tx: sm.tx, tz: sm.tz, half: sm.w / 2 });
  }
  if (data.itemZones) {
    const spots: ItemSpot[] = [];
    for (const z of data.itemZones) {
      const i = branchSampleAt(branches[0], z.s * sc);
      const sm = mainSamples[i];
      const laterals: number[] = [];
      for (let j = 0; j < z.count; j++) laterals.push(z.count === 1 ? (z.lateral[0] + z.lateral[1]) / 2 : z.lateral[0] + ((z.lateral[1] - z.lateral[0]) * j) / (z.count - 1));
      for (const r of z.risky ?? []) laterals.push(r.lateral);
      for (const l of laterals) spots.push({ x: sm.x + sm.tz * l, z: sm.z - sm.tx * l, y: surfaceY(branches[0], i, l) });
    }
    track.itemSpots = spots;
  }
  return track;
}

// Empalmes (B-02e): donde el corredor de una ruta B toca el de la principal, su peralte copia la inclinación del plano
// de la principal medida a lo largo de la lateral de la ruta (incluye la pendiente, porque los ejes no son paralelos);
// donde los asfaltos se solapan, además, su eje se apoya en ese plano. Así las dos losas coinciden y ningún kart queda
// hundido en la otra. Cada ajuste se funde al perfil propio en JUNCTION_BLEND_M metros.
const JUNCTION_BLEND_M = 20;
function matchJunctionBanks(branches: Branch[]): void {
  const main = branches[0];
  for (const br of branches) {
    if (br.closed) continue;
    const n = br.samples.length;
    const ds = br.length / (n - 1);
    const bank: (number | null)[] = [];
    const dy: (number | null)[] = [];
    for (const r of br.samples) {
      let best: TrackSample | null = null;
      let bd = Infinity;
      for (const m of main.samples) {
        if (Math.abs(m.y - r.y) > 4) continue;
        const d = (m.x - r.x) ** 2 + (m.z - r.z) ** 2;
        if (d < bd) {
          bd = d;
          best = m;
        }
      }
      const d = Math.sqrt(bd);
      if (!best || d > (best.w + r.w) / 2 + 2 * SHOULDER_W + WALL_T) {
        bank.push(null);
        dy.push(null);
        continue;
      }
      // El plano se mide en la principal junto al solape: a mitad de camino hacia su eje (sin pasar el borde de la ruta).
      const latM = (best.x - r.x) * r.tz - (best.z - r.z) * r.tx;
      const lat = Math.sign(latM) * Math.min(Math.abs(latM) / 2, r.w / 2 + SHOULDER_W);
      const px = r.x + r.tz * lat;
      const pz = r.z - r.tx * lat;
      let m = best;
      let md = Infinity;
      for (const q of main.samples) {
        if (Math.abs(q.y - r.y) > 4) continue;
        const e = (q.x - px) ** 2 + (q.z - pz) ** 2;
        if (e < md) {
          md = e;
          m = q;
        }
      }
      const tb = Math.tan(m.bank);
      const gx = m.tx * m.slope - m.tz * tb;
      const gz = m.tz * m.slope + m.tx * tb;
      const g = r.tz * gx - r.tx * gz;
      bank.push(Math.atan(-g));
      dy.push(d < (best.w + r.w) / 2 ? m.y + (px - m.x) * gx + (pz - m.z) * gz - lat * g - r.y : null);
    }
    // Valor del solape más cercano y peso (1 en el solape, 0 a JUNCTION_BLEND_M de él).
    const spread = (v: (number | null)[]): { val: number; w: number }[] => {
      const out = v.map(() => ({ val: 0, w: 0 }));
      for (let k = 0; k < n; k++) {
        for (let o = 0; o * ds < JUNCTION_BLEND_M; o++) {
          const j = [k - o, k + o].find((q) => q >= 0 && q < n && v[q] !== null);
          if (j === undefined) continue;
          out[k] = { val: v[j] as number, w: 1 - (o * ds) / JUNCTION_BLEND_M };
          break;
        }
      }
      return out;
    };
    const bs = spread(bank);
    const ys = spread(dy);
    br.samples.forEach((sm, k) => {
      sm.bank += (bs[k].val - sm.bank) * bs[k].w;
      sm.y += ys[k].val * ys[k].w;
    });
    br.samples.forEach((sm, k) => {
      sm.slope = k < n - 1 ? (br.samples[k + 1].y - sm.y) / ds : (sm.y - br.samples[k - 1].y) / ds;
    });
  }
}

export const GORE_MAX_GAP = 4.3; // m entre asfaltos hasta los que la isla rellena el hueco

// Islas en el arranque y la llegada de cada ruta B: ahí donde el hueco entre los dos asfaltos va de 0 a GORE_MAX_GAP.
function buildGores(track: Track): Gore[] {
  const main = track.branches[0];
  const out: Gore[] = [];
  const nearestMain = (x: number, z: number, y: number): number => {
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < main.samples.length; i++) {
      const m = main.samples[i];
      if (Math.abs(m.y - y) > 5) continue;
      const d = (m.x - x) ** 2 + (m.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  };
  track.branches.forEach((br, bi) => {
    if (br.closed) return;
    for (const atEnd of [false, true]) {
      const pts: GorePoint[] = [];
      let started = false;
      for (let k = 0; k < Math.min(120, br.samples.length); k++) {
        const r = br.samples[atEnd ? br.samples.length - 1 - k : k];
        const mi = nearestMain(r.x, r.z, r.y);
        if (mi < 0) continue;
        const m = main.samples[mi];
        const d = Math.hypot(r.x - m.x, r.z - m.z);
        if (d < 0.01) continue;
        const g = d - (m.w + r.w) / 2;
        if (g <= 0) {
          if (started) break;
          continue;
        }
        if (g > GORE_MAX_GAP) break;
        started = true;
        const ux = (r.x - m.x) / d;
        const uz = (r.z - m.z) / d;
        const ea = m.w / 2;
        const eb = d - r.w / 2;
        const lat = (r.x - m.x) * m.tz - (r.z - m.z) * m.tx;
        const ya = m.y - (lat >= 0 ? ea : -ea) * Math.tan(m.bank);
        const lr = (m.x - r.x) * r.tz - (m.z - r.z) * r.tx;
        const yb = r.y - (lr >= 0 ? r.w / 2 : -r.w / 2) * Math.tan(r.bank);
        pts.push({
          x: m.x + ux * (ea + eb) / 2, z: m.z + uz * (ea + eb) / 2, y: (ya + yb) / 2, hw: g / 2, ya, yb,
          ax: m.x + ux * ea, az: m.z + uz * ea, bx: m.x + ux * eb, bz: m.z + uz * eb,
        });
      }
      if (pts.length >= 2) out.push({ kind: 'gore', branch: bi, pts });
    }
  });
  return out;
}

// s de la rama -> s de la ruta principal (las rutas B se mapean proporcionalmente entre from y to).
export function toMainS(br: Branch, s: number): number {
  if (br.closed) return s;
  return br.from + (Math.max(0, Math.min(br.length, s)) / br.length) * (br.to - br.from);
}

interface Candidate {
  i: number;
  d2: number;
  along: number;
  lateral: number;
}

function scan(br: Branch, x: number, z: number, center: number | undefined, win: number): Candidate {
  const sm = br.samples;
  const n = sm.length;
  let best = 0;
  let bestD = Infinity;
  const consider = (i: number) => {
    const dx = x - sm[i].x;
    const dz = z - sm[i].z;
    const d = dx * dx + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  };
  if (center === undefined) {
    for (let i = 0; i < n; i++) consider(i);
  } else {
    for (let o = -win; o <= win; o++) {
      const i = br.closed ? (((center + o) % n) + n) % n : center + o;
      if (i >= 0 && i < n) consider(i);
    }
  }
  const m = sm[best];
  const dx = x - m.x;
  const dz = z - m.z;
  const along = dx * m.tx + dz * m.tz;
  const lateral = dx * m.tz - dz * m.tx; // proyección sobre la normal izquierda (tz, -tx)
  // Pasado el extremo de una rama abierta no hay suelo de esa rama.
  const d2 = !br.closed && ((best === 0 && along < -1) || (best === n - 1 && along > 1)) ? Infinity : bestD;
  return { i: best, d2, along, lateral };
}

// Rampa de la principal que contiene el punto (s, lateral), o -1.
export function rampAt(track: Track, s: number, lateral: number): number {
  for (let i = 0; i < track.ramps.length; i++) {
    const r = track.ramps[i];
    if (s >= r.s0 && s <= r.s1 && Math.abs(lateral - r.lateral) <= r.w / 2) return i;
  }
  return -1;
}

// Búsqueda de la muestra más cercana. Con hint (índice de muestra en la rama `branch`), solo mira una
// ventana alrededor de él, y cambia de rama únicamente si otra queda claramente más cerca (bifurcaciones).
// `y` (altura actual del que consulta, opcional): una rama vecina solo gana si su suelo queda a menos de 3 m de esa altura.
export function queryTrack(track: Track, x: number, z: number, hint?: number, branch = 0, y?: number): TrackQuery {
  const bs = track.branches;
  let bi = 0;
  let c: Candidate;
  if (bs.length === 1) {
    c = scan(bs[0], x, z, hint, HINT_WINDOW);
  } else if (hint === undefined) {
    c = scan(bs[0], x, z, undefined, 0);
    for (let b = 1; b < bs.length; b++) {
      const o = scan(bs[b], x, z, undefined, 0);
      if (o.d2 < c.d2) {
        c = o;
        bi = b;
      }
    }
  } else {
    bi = Math.min(branch, bs.length - 1);
    c = scan(bs[bi], x, z, hint, HINT_WINDOW);
    const cur = bs[bi];
    const sMain = toMainS(cur, cur.samples[Math.min(hint, cur.samples.length - 1)].s);
    let bestD = c.d2 === Infinity ? Infinity : Math.sqrt(c.d2) - SWITCH_MARGIN;
    for (let b = 0; b < bs.length; b++) {
      if (b === bi) continue;
      const br = bs[b];
      let center: number;
      if (br.closed) {
        if (br.length <= 0) continue;
        center = Math.round((sMain / br.length) * br.samples.length);
      } else {
        if (cur.closed === false || sMain < br.from - FORK_REACH || sMain > br.to + FORK_REACH) continue;
        const f = Math.max(0, Math.min(1, (sMain - br.from) / (br.to - br.from)));
        center = Math.round(f * (br.samples.length - 1));
      }
      const o = scan(br, x, z, center, HINT_WINDOW);
      let d = o.d2 === Infinity ? Infinity : Math.sqrt(o.d2);
      if (y !== undefined && d < Infinity && Math.abs(br.samples[o.i].y - y) >= SWITCH_HEIGHT) d = Infinity;
      if (d < bestD || (c.d2 === Infinity && d < Infinity && bestD === Infinity)) {
        bestD = d;
        c = o;
        bi = b;
      }
    }
  }
  const br = bs[bi];
  const sm = br.samples[c.i];
  const n = br.samples.length;
  const sBranch = sm.s + c.along;
  const s = br.closed ? ((sBranch % track.length) + track.length) % track.length : toMainS(br, sBranch);

  // Altura, ancho y peralte: interpolación con la muestra vecina hacia la que está el punto.
  const ds = br.length / (br.closed ? n : n - 1);
  const dir = c.along >= 0 ? 1 : -1;
  let j = c.i + dir;
  if (br.closed) j = ((j % n) + n) % n;
  else j = Math.max(0, Math.min(n - 1, j));
  const nb = br.samples[j];
  const t = Math.min(1, Math.abs(c.along) / ds);
  const lerp = (a: number, b: number): number => a + (b - a) * t;
  // En un escalón no hay rampa: el piso de arriba termina en su muestra y ahí mismo empieza el de abajo.
  const cliff = dir > 0 ? sm.cliff : nb.cliff;
  const yc = cliff ? (dir > 0 && c.along > 0 ? nb.y : sm.y) : j === c.i ? sm.y + c.along * sm.slope : lerp(sm.y, nb.y);
  const w = lerp(sm.w, nb.w);
  const bank = lerp(sm.bank, nb.bank);
  const slope = dir > 0 ? sm.slope : nb.slope;
  const cup = lerp(sm.bowl ?? 0, nb.bowl ?? 0) / ((w * w) / 4); // m por m² de lateral
  const tb = Math.tan(bank) - 2 * cup * c.lateral;
  const hole = br.holes.some(([a, b]) => sBranch > a && sBranch < b);
  const ramp = bi === 0 ? rampAt(track, sBranch, c.lateral) : -1;
  const up = ramp < 0 ? 0 : track.ramps[ramp].h / (track.ramps[ramp].s1 - track.ramps[ramp].s0); // pendiente propia
  return {
    index: c.i, branch: bi, lateral: c.lateral, s,
    y: yc - c.lateral * Math.tan(bank) + cup * c.lateral * c.lateral + (ramp < 0 ? 0 : up * (sBranch - track.ramps[ramp].s0)), w, bank, slope: slope + up,
    gx: (slope + up) * sm.tx - tb * sm.tz,
    gz: (slope + up) * sm.tz + tb * sm.tx,
    hole, ramp,
  };
}

// ¿El punto, pasado el muro de su rama (`q`), está en la calzada de la otra rama del empalme? Ahí no hay muro.
export function onOtherRoad(track: Track, q: TrackQuery, x: number, z: number): boolean {
  for (let b = 0; b < track.branches.length; b++) {
    const br = track.branches[b];
    if (b === q.branch || (!br.closed && (q.s < br.from - FORK_REACH || q.s > br.to + FORK_REACH))) continue;
    const at = br.closed ? q.s / br.length : (q.s - br.from) / (br.to - br.from);
    const o = scan(br, x, z, Math.round(Math.max(0, Math.min(1, at)) * (br.samples.length - 1)), HINT_WINDOW);
    const sm = br.samples[o.i];
    if (o.d2 < Infinity && Math.abs(o.lateral) < sm.w / 2 + kartWallMargin(track) && Math.abs(sm.y - o.lateral * Math.tan(sm.bank) - q.y) < 1.5) return true;
  }
  return false;
}

// Muro más cercano para un punto que quedó fuera de la calzada de todas las ramas: el de su rama o, en un empalme, el de
// la otra si se metió menos en ese (si no, al separarse las calzadas el kart saltaría de un muro al otro).
// `side`: lado de esa rama (+ = izquierda); `depth`: m que hay que volver.
export function nearestWall(track: Track, q: TrackQuery, x: number, z: number): { sm: TrackSample; side: 1 | -1; depth: number } {
  const margin = kartWallMargin(track);
  let sm = track.branches[q.branch].samples[q.index];
  let side: 1 | -1 = q.lateral > 0 ? 1 : -1;
  let depth = Math.abs(q.lateral) - q.w / 2 - margin;
  for (let b = 0; b < track.branches.length; b++) {
    const br = track.branches[b];
    if (b === q.branch || (!br.closed && (q.s < br.from - FORK_REACH || q.s > br.to + FORK_REACH))) continue;
    const at = br.closed ? q.s / br.length : (q.s - br.from) / (br.to - br.from);
    const o = scan(br, x, z, Math.round(Math.max(0, Math.min(1, at)) * (br.samples.length - 1)), HINT_WINDOW);
    const m = br.samples[o.i];
    const d = Math.abs(o.lateral) - m.w / 2 - margin;
    if (o.d2 === Infinity || d >= depth || Math.abs(m.y - o.lateral * Math.tan(m.bank) - q.y) >= 1.5) continue;
    sm = m;
    side = o.lateral > 0 ? 1 : -1;
    depth = Math.max(0, d);
  }
  return { sm, side, depth };
}

// Muestra a `dist` m por delante de (rama, índice): sigue la rama y, al terminar una ruta B, la principal.
// Con `take` (id de una ruta), desde la principal entra a esa ruta en su bifurcación.
export function sampleAhead(track: Track, branch: number, index: number, dist: number, take?: number, leave = false): TrackSample {
  const bs = track.branches;
  let br = bs[branch] ?? bs[0];
  if (leave && !br.closed) {
    // Abandona la ruta B: apunta a la principal, al s equivalente más `dist`.
    const main = bs[0];
    return main.samples[branchSampleAt(main, toMainS(br, br.samples[Math.min(index, br.samples.length - 1)].s) + dist)];
  }
  let i = index;
  let left = dist;
  if (br.closed && take !== undefined && take > 0) {
    const r = bs[take];
    const sNow = br.samples[i].s;
    const toFork = r.from - sNow;
    if (toFork >= 0 && toFork < track.length / 2) {
      if (left <= toFork) return br.samples[branchSampleAt(br, sNow + left)];
      br = r;
      i = 0;
      left -= toFork;
    }
  }
  const ds = br.length / (br.closed ? br.samples.length : br.samples.length - 1);
  const n = br.samples.length;
  if (br.closed) return br.samples[(((i + Math.round(left / ds)) % n) + n) % n];
  const k = i + Math.round(left / ds);
  if (k <= n - 1) return br.samples[Math.max(0, k)];
  const main = bs[0];
  const rest = (k - (n - 1)) * ds;
  return main.samples[branchSampleAt(main, br.to + rest)];
}

// Pose del suelo bajo un kart: ángulos para dibujarlo apoyado en la Pista.
export function surfaceTilt(track: Track, x: number, z: number, heading: number, hint: number, branch: number): { pitch: number; roll: number } {
  const q = queryTrack(track, x, z, hint, branch);
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const along = q.gx * fx + q.gz * fz;
  const right = q.gx * -fz + q.gz * fx;
  return { pitch: Math.atan(along), roll: Math.atan(right) };
}
