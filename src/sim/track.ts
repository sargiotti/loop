// Pista como datos: spline Catmull-Rom cerrado muestreado a ~1 m. Puro: sin three ni DOM.
// Convención: el lado "+" (izquierda) es el de un Kart que mira en la dirección de la tangente.

export interface TrackData {
  name: string;
  width: number;
  points: number[][]; // [x, z] de cada punto de control, y = 0
}

export interface TrackSample {
  x: number;
  z: number;
  tx: number; // tangente unitaria
  tz: number;
  s: number; // distancia acumulada desde la largada
}

export interface Track {
  samples: TrackSample[];
  length: number;
  width: number;
}

export const WALL_MARGIN = 4; // m más allá del borde de la Pista: la pared invisible (kart y Tuerca)

export interface TrackQuery {
  index: number; // muestra más cercana
  lateral: number; // distancia con signo al centro (+ = izquierda)
  s: number; // distancia recorrida en [0, length)
}

// La largada es la muestra 0, mirando en la dirección de su tangente.
export const START_INDEX = 0;

const SAMPLE_SPACING = 1;
const DENSE_PER_SEGMENT = 200;
const HINT_WINDOW = 20; // muestras a cada lado del hint

type Vec2 = [number, number];

function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

export function buildTrack(data: TrackData): Track {
  const pts = data.points as Vec2[];
  const n = pts.length;

  const dense: Vec2[] = [];
  for (let k = 0; k < n; k++) {
    const p0 = pts[(k - 1 + n) % n];
    const p1 = pts[k];
    const p2 = pts[(k + 1) % n];
    const p3 = pts[(k + 2) % n];
    for (let i = 0; i < DENSE_PER_SEGMENT; i++) {
      dense.push(catmullRom(p0, p1, p2, p3, i / DENSE_PER_SEGMENT));
    }
  }
  dense.push(dense[0]); // cierre

  const cum: number[] = [0];
  for (let i = 1; i < dense.length; i++) {
    const [ax, az] = dense[i - 1];
    const [bx, bz] = dense[i];
    cum.push(cum[i - 1] + Math.hypot(bx - ax, bz - az));
  }
  const length = cum[cum.length - 1];

  // Remuestreo por longitud de arco: muestras equiespaciadas.
  const count = Math.round(length / SAMPLE_SPACING);
  const ds = length / count;
  const pos: Vec2[] = [];
  let k = 0;
  for (let j = 0; j < count; j++) {
    const a = j * ds;
    while (cum[k + 1] < a) k++;
    const f = (a - cum[k]) / (cum[k + 1] - cum[k]);
    const [ax, az] = dense[k];
    const [bx, bz] = dense[k + 1];
    pos.push([ax + (bx - ax) * f, az + (bz - az) * f]);
  }

  const samples: TrackSample[] = pos.map(([x, z], j) => {
    const [px, pz] = pos[(j - 1 + count) % count];
    const [nx, nz] = pos[(j + 1) % count];
    const dx = nx - px;
    const dz = nz - pz;
    const len = Math.hypot(dx, dz);
    return { x, z, tx: dx / len, tz: dz / len, s: j * ds };
  });

  return { samples, length, width: data.width };
}

// Búsqueda de la muestra más cercana. Con hint, solo mira una ventana alrededor de él.
export function queryTrack(track: Track, x: number, z: number, hint?: number): TrackQuery {
  const { samples } = track;
  const n = samples.length;
  let best = 0;
  let bestD = Infinity;
  const consider = (i: number) => {
    const dx = x - samples[i].x;
    const dz = z - samples[i].z;
    const d = dx * dx + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  };

  if (hint === undefined) {
    for (let i = 0; i < n; i++) consider(i);
  } else {
    for (let o = -HINT_WINDOW; o <= HINT_WINDOW; o++) consider((((hint + o) % n) + n) % n);
  }

  const sm = samples[best];
  const dx = x - sm.x;
  const dz = z - sm.z;
  const along = dx * sm.tx + dz * sm.tz;
  const lateral = dx * sm.tz - dz * sm.tx; // proyección sobre la normal izquierda (tz, -tx)
  const s = (((sm.s + along) % track.length) + track.length) % track.length;
  return { index: best, lateral, s };
}
