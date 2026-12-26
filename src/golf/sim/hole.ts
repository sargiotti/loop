// Terreno de un Hoyo (G-01). Sin Three ni DOM. Cada Hoyo es su propio nivel: se define en yardas, visto de arriba (x a la derecha,
// y hacia la bandera), y de ahí salen una grilla de distancias a cada zona y otra de alturas. La simulación y el dibujo leen lo mismo.
// Mundo: metros, x a la derecha, z = -y (hacia adelante es -z).
export const YARD = 0.9144;
export type Surface = 'tee' | 'green' | 'fringe' | 'fairway' | 'semi' | 'rough' | 'bunker' | 'sand' | 'ice' | 'stream' | 'water';

export type Shape = { tube: readonly (readonly [x: number, y: number, r: number])[] } | { oval: readonly [x: number, y: number, a: number, b: number, rot: number] };
export interface HoleDef {
  id: string;
  par: number;
  world?: 'snow'; // qué lugar es, si no es la playa ni el cañón
  seed: number;
  tee: readonly [x: number, y: number];
  teeRise: number; // m del lugar de salida sobre el mar
  pin: readonly [x: number, y: number];
  route: readonly (readonly [x: number, y: number])[]; // dónde conviene que pique la pelota, en orden (sin la bandera)
  land: readonly Shape[];
  mesa?: readonly (number | readonly (readonly [x: number, y: number, h: number])[])[]; // Hoyos de mesetas: altura de cada forma de `land` (o por puntos). Sin playa ni mar: el borde es un precipicio
  cliff?: number; // m en que se pasa de una meseta a la que toca: con pocos queda una pared de piedra
  // El lugar donde está el Hoyo, en líneas de altura (yardas y metros): crestas, fondos de valle, laderas. El suelo sigue cientos de metros y `land`
  // es el corredor de juego tallado ahí: donde el lugar es más alto queda pared; donde es más bajo, precipicio; donde es parejo, sigue el prado.
  place?: readonly (readonly (readonly [x: number, y: number, h: number])[])[];
  crag?: number; // m de alto de la pared antes de volverse ladera
  edge?: number; // m en que el corredor se une con el lugar: pocos = pared a pique, muchos = loma suave
  cuts?: readonly { shape: Shape; to: number }[]; // grietas que bajan hasta esa altura
  ridges?: readonly { shape: Shape; h: number }[]; // paredes de piedra sueltas, h en metros sobre el suelo
  movers?: readonly Mover[]; // lo que se pasea a ritmo fijo y desvía la pelota
  ice?: readonly { shape: Shape; rise: number; out?: Shape }[]; // lagos y ríos congelados: planos y a su altura, la pelota patina. `out`: una isla en el medio
  mills?: readonly Mill[]; // molinos que giran a ritmo fijo: las aspas frenan la pelota
  fairway: readonly Shape[];
  green: Shape;
  greenRise: number; // m sobre el mar
  greenTilt: readonly [x: number, y: number]; // pendiente (m por m) hacia la derecha y hacia adelante
  bunkers: readonly Shape[];
  stream?: { tube: readonly (readonly [x: number, y: number, r: number])[]; rise: number; speed: number; bank: readonly [x: number, y: number] }; // `bank`: dónde deja la corriente a la pelota
  beach?: number; // m de arena desde la orilla, si no es lo normal
  rise: number; // m: altura media tierra adentro
  levels?: readonly (readonly [x: number, y: number, h: number])[]; // Hoyos que suben: altura del terreno alrededor de cada punto, en vez de `rise`
  bumps: readonly (readonly [x: number, y: number, r: number, h: number])[]; // lomas y hoyas
  trees: readonly (readonly [x: number, y: number, count: number, spread: number])[];
  pillars?: readonly (readonly [x: number, y: number, h: number])[]; // columnas de piedra, h en metros: la pelota rebota
  blocks?: readonly Block[]; // lo que choca de la pieza propia del Hoyo
}
// Cilindro parado, en metros sobre el pie de la pieza; con `base`, cuelga en el aire; con `own`, está suelto y apoya en su propio suelo.
// La arena y las hojas casi no devuelven.
export interface Block { at: readonly [x: number, y: number]; r: number; h: number; base?: number; of?: Stuff; own?: boolean }
export type Stuff = 'stone' | 'sand' | 'tree';
export interface Mill { at: readonly [x: number, y: number]; turn: number; size: number; every: number } // turn: grados hacia donde miran las aspas (0 = a la salida); every: s por vuelta
// Recorrido en yardas. Sin altura es una vuelta cerrada por el suelo; con altura (m) es un cable de torre a torre. `every`: s que tarda en hacerlo entero.
export interface Mover { kind: 'pinguino' | 'gondola'; path: readonly (readonly [x: number, y: number, h?: number])[]; every: number; count?: number }
export interface Walker { kind: Mover['kind']; pts: { x: number; y: number; z: number }[]; every: number; late: number; r: number; h: number } // late: 0..1 de la vuelta
export interface Tree { x: number; z: number; y: number; h: number; r: number; turn: number } // r: radio de la copa
export interface Hole {
  def: HoleDef;
  length: number; // yardas de la salida a la bandera, por la ruta
  beach: number; // m de arena desde la orilla
  mesa: boolean; // el borde es un precipicio y abajo pasa el río
  world: 'beach' | 'canyon' | 'snow';
  x0: number; z0: number; nx: number; nz: number; // grilla de 1 m
  heights: Float32Array;
  fields: Record<'land' | 'fairway' | 'green' | 'bunker' | 'stream' | 'ice', Float32Array>; // m al borde (negativo = adentro)
  tee: { x: number; y: number; z: number };
  pin: { x: number; y: number; z: number };
  trees: Tree[];
  pillars: { x: number; y: number; z: number; h: number }[];
  blocks: { x: number; z: number; r: number; base: number; top: number; of: Stuff }[];
  mills: { x: number; y: number; z: number; foot: number; turn: number; size: number; every: number }[]; // y: altura del eje
  movers: Walker[];
  blockY: number; // el pie de la pieza que choca: el punto más bajo donde apoya
  streamPath: { x: number; y: number; z: number; r: number }[]; // de arriba hacia el mar, a nivel del agua
  height(x: number, z: number): number;
  icy(x: number, z: number): number; // m a la orilla del hielo más cercano (negativo = adentro)
  far(x: number, z: number): number; // el terreno del lugar, también fuera de la grilla
  top(x: number, z: number): number; // lo mismo, pero en las mesetas sigue de largo pasado el borde: para dibujar
  normal(x: number, z: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number };
  field(name: keyof Hole['fields'], x: number, z: number): number;
  surface(x: number, z: number): Surface;
}

const MARGIN = 45; // m de mar alrededor
const BEACH = 17; // m de arena desde la orilla
export const TEE_R = 4.2;
export const MILL = { axis: 14.6, front: 5.1, from: 2.2, to: 9, wide: 2 }; // m con size 1: alto del eje, cuánto sale, y de dónde a dónde va la tela de cada aspa
export const SEMI = 2.2; // m de pasto a media altura entre la calle y el pasto alto
const CRAG = 13; // m de la pared de un valle
const OUT = 33; // m que se puede jugar montaña adentro
export const REACH = 520; // m de montaña alrededor del Hoyo
const FAR = 60;
const DEEP = -0.5; // m: fondo del cañón, bajo el río
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const smooth = (a: number, b: number, v: number): number => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
const mix = (a: number, b: number, u: number): number => a + (b - a) * u;
export function random(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function noise2(seed: number): (x: number, y: number) => number {
  const r = random(seed);
  const g = Float32Array.from({ length: 1024 }, () => r() * 2 - 1);
  return (x, y) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const u = smooth(0, 1, x - i);
    const v = smooth(0, 1, y - j);
    const at = (a: number, b: number): number => g[(a & 31) * 32 + (b & 31)];
    return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
  };
}

// Curva suave por los puntos de un tubo, en metros del mundo.
type Path = { x: number; z: number; r: number }[];
function smoothPath(pts: readonly (readonly [number, number, number])[], per = 10): Path {
  const p = [pts[0], ...pts, pts[pts.length - 1]].map((q, i, a) =>
    i === 0 ? a[1].map((v, k) => 2 * v - a[2][k]) : i === a.length - 1 ? a[i - 1].map((v, k) => 2 * v - a[i - 2][k]) : [...q],
  );
  const out: Path = [];
  for (let i = 1; i < p.length - 2; i++) {
    for (let j = 0; j < per; j++) {
      const u = j / per;
      const c = [0, 1, 2].map((k) => {
        const [a, b, d, e] = [p[i - 1][k], p[i][k], p[i + 1][k], p[i + 2][k]];
        return 0.5 * (2 * b + (d - a) * u + (2 * a - 5 * b + 4 * d - e) * u * u + (3 * b - a - 3 * d + e) * u * u * u);
      });
      out.push({ x: c[0] * YARD, z: -c[1] * YARD, r: c[2] * YARD });
    }
  }
  const l = pts[pts.length - 1];
  out.push({ x: l[0] * YARD, z: -l[1] * YARD, r: l[2] * YARD });
  return out;
}
// Distancia al borde de un tubo; `near` devuelve en qué parte del recorrido (0..1).
function tubeDistance(path: Path, x: number, z: number, near?: { u: number }): number {
  let best = FAR * 4;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t) - mix(a.r, b.r, t);
    if (d < best) {
      best = d;
      if (near) near.u = (i + t) / (path.length - 1);
    }
  }
  return best;
}
function ovalDistance(o: readonly [number, number, number, number, number], x: number, z: number): number {
  const c = Math.cos((o[4] * Math.PI) / 180);
  const s = Math.sin((o[4] * Math.PI) / 180);
  const dx = x - o[0] * YARD;
  const dy = -z - o[1] * YARD;
  const u = (dx * c + dy * s) / (o[2] * YARD);
  const v = (-dx * s + dy * c) / (o[3] * YARD);
  const k = Math.hypot(u, v);
  const g = Math.hypot(u / (o[2] * YARD), v / (o[3] * YARD));
  return k < 1e-4 ? -Math.min(o[2], o[3]) * YARD : ((k - 1) * k) / g; // distancia de primer orden: pareja en todo el borde
}
type Field = (x: number, z: number) => number;
function shapeField(shapes: readonly Shape[]): Field {
  const fs = shapes.map((s): Field => {
    if ('oval' in s) return (x, z) => ovalDistance(s.oval, x, z);
    const path = smoothPath(s.tube);
    return (x, z) => tubeDistance(path, x, z);
  });
  return (x, z) => Math.min(FAR * 4, ...fs.map((f) => f(x, z)));
}

export function buildHole(def: HoleDef): Hole {
  const rough = noise2(def.seed);
  const landF = shapeField(def.land);
  const fairF = shapeField(def.fairway);
  const greenF = shapeField([def.green]);
  const bunkF = shapeField(def.bunkers);
  const stream = def.stream && smoothPath(def.stream.tube);
  const ices = (def.ice ?? []).map((q) => ({ far: shapeField([q.shape]), isle: q.out && shapeField([q.out]), rise: q.rise }));
  const ridges = (def.ridges ?? []).map((q) => ({ far: shapeField([q.shape]), h: q.h }));
  // Orilla y calle un poco irregulares: sin esto se notan los círculos.
  const edge = (x: number, z: number, k: number): number => (rough(x / 23 + 7, z / 23) * 0.7 + rough(x / 9, z / 9 + 5) * 0.3) * k;

  // Caja de la tierra
  let [xa, xb, za, zb] = [Infinity, -Infinity, Infinity, -Infinity];
  const grow = (x: number, z: number, r: number): void => {
    [xa, xb, za, zb] = [Math.min(xa, x - r), Math.max(xb, x + r), Math.min(za, z - r), Math.max(zb, z + r)];
  };
  for (const s of def.land) 'oval' in s ? grow(s.oval[0] * YARD, -s.oval[1] * YARD, Math.max(s.oval[2], s.oval[3]) * YARD) : smoothPath(s.tube).forEach((p) => grow(p.x, p.z, p.r));
  const x0 = Math.floor(xa - MARGIN);
  const z0 = Math.floor(za - MARGIN);
  const nx = Math.ceil(xb + MARGIN) - x0 + 1;
  const nz = Math.ceil(zb + MARGIN) - z0 + 1;
  const make = (): Float32Array => new Float32Array(nx * nz);
  const fields = { land: make(), fairway: make(), green: make(), bunker: make(), stream: make(), ice: make() };
  const heights = make();

  const [tx, tz] = [def.tee[0] * YARD, -def.tee[1] * YARD];
  const [px, pz] = [def.pin[0] * YARD, -def.pin[1] * YARD];
  const near = { u: 0 };
  // Entre un nivel y otro el terreno sube suave; cerca de cada punto queda casi llano.
  const levels = (def.levels ?? []).map(([x, y, h]) => [x * YARD, -y * YARD, h] as const);
  const rise = (x: number, z: number): number => {
    if (!levels.length) return def.rise;
    let [sum, all] = [0, 0];
    for (const [a, b, h] of levels) {
      const w = 1 / ((x - a) ** 2 + (z - b) ** 2 + 300) ** 1.7;
      sum += w * h;
      all += w;
    }
    return sum / all;
  };
  // Mesetas: cada una a su altura; donde dos se tocan, el terreno sube de una a la otra en unos metros.
  const mesas = def.mesa?.map((h, i) => {
    const pts = typeof h === 'number' ? [[0, 0, h] as const] : h.map(([x, y, v]) => [x * YARD, -y * YARD, v] as const);
    const far = shapeField([def.land[i]]);
    return { far, rise: (x: number, z: number): number => {
      let [sum, all] = [0, 0];
      for (const [a, b, v] of pts) {
        const w = 1 / ((x - a) ** 2 + (z - b) ** 2 + 60) ** 1.5;
        sum += w * v;
        all += w;
      }
      return sum / all;
    } };
  });
  const mesaRise = (x: number, z: number): number => {
    const d = mesas!.map((m, i) => m.far(x, z) + (def.cliff ? rough(x / 13 + i * 9, z / 13) * 2.6 : 0)); // la pared no es una curva perfecta
    const least = Math.min(...d);
    const soft = (def.cliff ?? 5) + (def.place ? Math.max(0, least) * 0.7 : 0); // lejos del corredor, un escalón entre dos terrazas se vuelve ladera
    let [sum, all] = [0, 0];
    mesas!.forEach((m, i) => {
      const w = Math.exp((least - d[i]) / soft);
      if (w < 0.002) return;
      sum += w * m.rise(x, z);
      all += w;
    });
    return sum / all;
  };
  // El lugar: promedio de sus líneas de altura, según lo cerca que pasa cada una, con filos y quebradas que crecen al alejarse del Hoyo.
  const lines = def.place?.map((l) => l.map(([x, y, h]) => [x * YARD, -y * YARD, h] as const));
  const cuts = (def.cuts ?? []).map((q) => ({ far: shapeField([q.shape]), to: q.to }));
  const wild = (x: number, z: number, f: number): number => {
    let [sum, all] = [0, 0];
    for (const l of lines!) {
      let [best, tall, near] = [Infinity, 0, 0];
      for (let i = 0; i < Math.max(1, l.length - 1); i++) {
        const [a, b] = [l[i], l[i + 1] ?? l[i]];
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const d = (x - a[0] - dx * t) ** 2 + (z - a[1] - dz * t) ** 2;
        const k = 1 / (d + 500) ** 3;
        best = Math.min(best, d);
        tall += k * mix(a[2], b[2], t);
        near += k;
      }
      const w = 1 / (best + 2600) ** 1.8;
      sum += (w * tall) / near;
      all += w;
    }
    const a = clamp(f / 240, 0, 1);
    const crest = 1 - 2 * Math.abs(rough(x / 92 + 5, z / 92 + 2));
    const beyond = Math.max(xa - x, x - xb, za - z, z - zb, 0);
    return mix(sum / all + a * (crest * 26 + rough(x / 37 + 1, z / 37 + 8) * 11) + clamp(f / 26, 0, 1) * rough(x / 15 + 6, z / 15) * 2.4, -18, smooth(REACH - 150, REACH - 20, beyond));
  };
  const streamLevel = (u: number): number => (def.stream ? def.stream.rise * (1 - u) : 0);
  const cell = { land: 0, fairway: 0, green: 0, bunker: 0, stream: 0, ice: 0 };
  const survey = (x: number, z: number): number => {
    const land = landF(x, z) + edge(x, z, 5);
    const fair = fairF(x, z) + edge(x + 40, z, 1.6);
    const green = greenF(x, z);
    const bunk = bunkF(x, z) + edge(x, z + 90, 0.8);
    const river = stream ? tubeDistance(stream, x, z, near) + edge(x + 90, z, 1.2) : FAR;
    cell.land = land;
    cell.fairway = fair;
    cell.green = green;
    cell.bunker = bunk;
    cell.stream = river;
    const inland = mesas ? 1 : smooth(-BEACH * 0.8, -BEACH - 24, land);
    let y = mesas ? (land > 6 && !lines ? DEEP : mesaRise(x, z)) : land > 0 ? -Math.min(7, land * 0.13) : 1.3 * smooth(0, -BEACH, land) + (rise(x, z) - 1.3) * inland;
    const calm = mix(1, 0.35, smooth(6, -4, fair));
    y += (rough(x / 38, z / 38) * 1.5 + rough(x / 15 + 3, z / 15) * 0.45) * inland * calm;
    for (const b of def.bumps) y += b[3] * Math.exp(-((x - b[0] * YARD) ** 2 + (z + b[1] * YARD) ** 2) / (b[2] * YARD) ** 2) * (mesas ? 1 : smooth(2, -BEACH, land));
    // Green: plano con caída suave y una onda.
    const g = smooth(13, 0.5, green);
    if (g > 0) {
      const gx = x - px;
      const gy = -(z - pz);
      y = mix(y, def.greenRise + gx * def.greenTilt[0] + gy * def.greenTilt[1] + rough(x / 11 + 20, z / 11) * 0.16, g);
    }
    const t = Math.hypot(x - tx, z - tz);
    y = mix(y, def.teeRise, smooth(17, TEE_R + 1.2, t));
    if (bunk < 3) y += -1.05 * smooth(0.6, -3, bunk) + 0.22 * smooth(3, 0.8, bunk) * smooth(-0.4, 0.8, bunk);
    if (river < 11) {
      const level = streamLevel(near.u);
      y = mix(y, Math.min(y, level + 0.45), smooth(11, 2.5, river));
      y = mix(y, level - 0.85, smooth(1.2, -2.5, river));
    }
    // Fuera del corredor manda el lugar, pero no de golpe: la pared sube en dos escalones y sigue en ladera; el precipicio cae casi a pique.
    let out = land;
    if (lines) {
      const f = landF(x, z) + edge(x + 15, z + 70, 5);
      out = f - OUT;
      if (f > 0) {
        const h = (def.crag ?? CRAG) * (1 + 0.42 * rough(x / 31 + 3, z / 31 + 11));
        const first = 0.5 + 0.25 * rough(x / 17 + 9, z / 17);
        const up = h * (first * smooth(0, 2.6, f) + (1 - first) * smooth(4.2, 7.2, f)) + Math.max(0, f - 6) * (0.85 + 0.25 * rough(x / 24, z / 24 + 6));
        const wide = (def.edge ?? 7) * (1.1 + 0.8 * rough(x / 43 + 2, z / 43 + 9));
        const goal = mix(y, wild(x, z, f), smooth(0, wide, f));
        y = clamp(goal, y - f * (2.6 + 1.4 * rough(x / 11, z / 11 + 3)), y + up);
      }
    }
    for (const q of cuts) {
      const f = q.far(x, z) + edge(x + 5, z + 44, 3);
      if (f < 0) y = Math.max(Math.min(q.to, y), y + f * 5);
    }
    // Hielo: plano, con la orilla de nieve que baja hasta él.
    let ice = FAR;
    for (const q of ices) {
      const f = Math.max(q.far(x, z), q.isle ? -q.isle(x, z) : -FAR) + edge(x + 60, z + 30, 1.8);
      if (f < 9) y = mix(y, f < 1.5 ? q.rise : Math.max(q.rise, mix(q.rise, y, smooth(1.5, 9, f))), smooth(9, 1.5, f));
      ice = Math.min(ice, f);
    }
    cell.ice = ice;
    if (lines) {
      // Fuera de juego: muy adentro de la montaña, o caído del corredor
      let least = Infinity;
      mesas!.forEach((m, i) => (least = i && m.far(x, z) > 45 ? least : Math.min(least, m.far(x, z) > 45 ? Infinity : m.rise(x, z))));
      cell.land = Math.max(out, least < Infinity ? (least - 5 - y) * 0.8 : out);
    }
    for (const q of ridges) {
      const f = q.far(x, z) + edge(x + 33, z, 2.2);
      if (f < 1) y += q.h * (0.86 + 0.3 * rough(x / 12, z / 12 + 4)) * smooth(1, -2.2, f) + 0.45 * clamp(-f - 1.5, 0, 6); // el lomo es redondo: arriba no queda nada
    }
    return y;
  };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      heights[k] = survey(x0 + i, z0 + j);
      for (const name of ['land', 'fairway', 'green', 'bunker', 'stream', 'ice'] as const) fields[name][k] = cell[name];
    }
  }

  const sample = (a: Float32Array, x: number, z: number): number => {
    const u = clamp(x - x0, 0, nx - 1.001);
    const v = clamp(z - z0, 0, nz - 1.001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const k = j * nx + i;
    return mix(mix(a[k], a[k + 1], u - i), mix(a[k + nx], a[k + nx + 1], u - i), v - j);
  };
  // Altura con B-spline cuadrática: la pendiente no salta de una celda a otra y la pelota rueda parejo.
  const weights = (f: number): [number, number, number] => [0.5 * (0.5 - f) ** 2, 0.75 - f * f, 0.5 * (0.5 + f) ** 2];
  const top = (x: number, z: number): number => {
    const u = clamp(x - x0, 1, nx - 2);
    const v = clamp(z - z0, 1, nz - 2);
    const i = Math.round(u);
    const j = Math.round(v);
    const wx = weights(u - i);
    const wz = weights(v - j);
    let y = 0;
    for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) y += heights[(j + b - 1) * nx + i + a - 1] * wx[a] * wz[b];
    return y;
  };
  const field = (name: keyof Hole['fields'], x: number, z: number): number => sample(fields[name], x, z);
  const far = (x: number, z: number): number => (lines && (x < x0 + 1 || z < z0 + 1 || x > x0 + nx - 2 || z > z0 + nz - 2) ? survey(x, z) : top(x, z));
  const height = lines ? far : mesas ? (x: number, z: number): number => (field('land', x, z) > 0 ? DEEP : top(x, z)) : top;

  const hole: Hole = {
    def, x0, z0, nx, nz, heights, fields, height, far, top, field,
    icy: (x, z) => Math.min(FAR, ...ices.map((q) => Math.max(q.far(x, z), q.isle ? -q.isle(x, z) : -FAR))),
    beach: def.beach ?? (mesas ? 0 : BEACH),
    mesa: !!mesas,
    world: def.world ?? (mesas ? 'canyon' : 'beach'),
    length: Math.round([def.tee, ...def.route, def.pin].reduce((s, p, i, a) => (i ? s + Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) : 0), 0)),
    tee: { x: tx, y: height(tx, tz), z: tz },
    pin: { x: px, y: height(px, pz), z: pz },
    trees: [],
    pillars: (def.pillars ?? []).map(([x, y, h]) => ({ x: x * YARD, y: height(x * YARD, -y * YARD), z: -y * YARD, h })),
    blocks: [],
    mills: [],
    movers: [],
    blockY: Math.min(...(def.blocks ?? []).filter((b) => !b.base && !b.own).map(({ at }) => height(at[0] * YARD, -at[1] * YARD))),
    streamPath: stream ? stream.map((p, i) => ({ ...p, y: streamLevel(i / (stream.length - 1)) })) : [],
    normal(x, z, out) {
      const e = 0.35;
      const dx = (top(x + e, z) - top(x - e, z)) / (2 * e);
      const dz = (top(x, z + e) - top(x, z - e)) / (2 * e);
      const l = Math.hypot(dx, 1, dz);
      out.x = -dx / l;
      out.y = 1 / l;
      out.z = -dz / l;
      return out;
    },
    surface(x, z) {
      const land = field('land', x, z);
      if (field('stream', x, z) < 0 && land < 0) return 'stream';
      if (land > 0) return 'water';
      const green = field('green', x, z);
      if (green < 0) return 'green';
      if (field('bunker', x, z) < 0) return 'bunker';
      if (green < 2.6) return 'fringe';
      if (Math.hypot(x - tx, z - tz) < TEE_R) return 'tee';
      if (field('ice', x, z) < 0) return 'ice';
      if (field('fairway', x, z) < 0) return 'fairway';
      return land > -hole.beach ? 'sand' : field('fairway', x, z) < SEMI ? 'semi' : 'rough';
    },
  };
  for (const { at, r, h, base = 0, of = 'stone', own } of def.blocks ?? []) {
    const [x, z] = [at[0] * YARD, -at[1] * YARD];
    const foot = own ? height(x, z) : hole.blockY;
    hole.blocks.push({ x, z, r, base: foot + base, top: foot + h, of });
  }
  for (const { at, turn, size, every } of def.mills ?? []) {
    const [x, z] = [at[0] * YARD, -at[1] * YARD];
    const foot = height(x, z);
    hole.mills.push({ x, z, foot, y: foot + MILL.axis * size, turn: (turn * Math.PI) / 180, size, every });
    hole.blocks.push({ x, z, r: 4.1 * size, base: foot, top: foot + 8 * size, of: 'stone' }, { x, z, r: 3.1 * size, base: foot + 8 * size, top: foot + 18.4 * size, of: 'tree' });
  }
  for (const { kind, path, every, count = 1 } of def.movers ?? []) {
    const cable = path[0][2] !== undefined;
    const line = cable
      ? path.slice(1).flatMap(([x, y, h], i) => Array.from({ length: 24 }, (_, k) => { // cada tramo hace panza
        const [a, u] = [path[i], (k + (i ? 1 : 0)) / (i ? 24 : 23)];
        return { x: mix(a[0], x, u) * YARD, z: -mix(a[1], y, u) * YARD, r: mix(a[2]!, h!, u) - Math.hypot(x - a[0], y - a[1]) * 0.1 * u * (1 - u) };
      }))
      : smoothPath([...path, path[0]].map(([x, y]) => [x, y, 0] as const));
    // Puntos a distancia pareja: anda siempre a la misma velocidad
    const long = line.map((p, i) => (i ? Math.hypot(p.x - line[i - 1].x, p.z - line[i - 1].z) : 0));
    const total = long.reduce((s, v) => s + v, 0);
    const pts: Walker['pts'] = [];
    for (let i = 0, k = 1, past = 0; i <= 96; i++) {
      const at = (total * i) / 96;
      while (k < line.length - 1 && past + long[k] < at) past += long[k++];
      const u = clamp((at - past) / (long[k] || 1), 0, 1);
      const [x, z] = [mix(line[k - 1].x, line[k].x, u), mix(line[k - 1].z, line[k].z, u)];
      pts.push({ x, z, y: cable ? mix(line[k - 1].r, line[k].r, u) : height(x, z) });
    }
    for (let i = 0; i < count; i++) hole.movers.push({ kind, pts, every, late: i / count, r: kind === 'gondola' ? 1.9 : 0.95, h: kind === 'gondola' ? 3.5 : 2.4 });
  }
  const r = random(def.seed + 99);
  const gauss = (): number => r() + r() + r() - 1.5;
  for (const [cx, cy, count, spread] of def.trees) {
    for (let n = 0, tries = 0; n < count && tries < count * 12; tries++) {
      const x = (cx + gauss() * spread * 1.4) * YARD;
      const z = -(cy + gauss() * spread * 2) * YARD;
      if (field('land', x, z) > (mesas ? -3 : -6) || field('fairway', x, z) < 3.5 || field('green', x, z) < 7 || field('bunker', x, z) < 3 || field('stream', x, z) < 4 || field('ice', x, z) < 4 || Math.hypot(x - tx, z - tz) < 14) continue;
      if (hole.pillars.some((p) => Math.hypot(p.x - x, p.z - z) < 7) || hole.blocks.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 5)) continue;
      if (hole.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3.2)) continue;
      if (hole.world === 'snow') { // pinos: `h` es el alto total
        if (hole.normal(x, z, { x: 0, y: 1, z: 0 }).y < 0.8) continue; // en la pared no crecen
        hole.trees.push({ x, z, y: height(x, z), h: 8.5 + r() * 5, r: 2.3 + r() * 0.9, turn: r() * Math.PI * 2 });
        n++;
        continue;
      }
      hole.trees.push({ x, z, y: height(x, z), h: mesas ? 5.6 + r() * 2.8 : 8.5 + r() * 4.5, r: (mesas ? 2.9 : 2.5) + r() * 0.7, turn: r() * Math.PI * 2 });
      n++;
    }
  }
  return hole;
}
