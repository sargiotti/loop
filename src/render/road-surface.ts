import { rampAt, toMainS } from '../sim/track';
import { buildRoadIndex, edgeCover, ROUTE_RAISE, STRIPE_RAISE, stripeLift, stripeSpans, tipSpan } from './road-overlap';
import type { Branch, Track } from '../sim/track';

// Altura visual del asfalto sobre la superficie de la simulación: único lugar que la define.
// `track-mesh.ts` dibuja con estas alturas y `scene.ts` apoya karts, ruedas y sombras de contacto en ellas.

// Pista gris (test-loop.glb, art/models/build-track.mjs): pasto en 0, asfalto a 0,06 y cordones de 1 m a 0,08.
const GREY_ASPHALT = 0.06;
const GREY_CURB = 0.08;
const GREY_CURB_W = 1;
// Pistas procedurales: la principal va en 0 y las rutas B, ROUTE_RAISE más arriba.
export const STRIPE_W = 0.5; // m de ancho del borde a rayas
export const SEAM_W = 1.5; // m en los que la losa de una ruta B baja a la principal: sin escalón no hay línea de tinta que la cruce
export const MARK_RAISE = 0.05; // pads de turbo y línea de largada, sobre la losa de su rama
export const START_CELL = 1.5; // m de lado (a lo largo) de los cuadros de la largada: dos filas desde s = 0

export const branchRaise = (branch: number): number => (branch > 0 ? ROUTE_RAISE : 0);

export interface RoadPoint {
  y: number; // altura visual del suelo
  lift: number; // cuánto se dibuja por encima de la superficie de la simulación
  gx: number; // gradiente de altura en el mundo
  gz: number;
  ok: boolean; // hay suelo (no es un hueco ni queda fuera de los muros)
}
export const createRoadPoint = (): RoadPoint => ({ y: 0, lift: 0, gx: 0, gz: 0, ok: false });

export interface RoadSurface {
  // Suelo visual en (x, z) sobre la rama, buscando desde la muestra `hint`. Escribe en `out` (sin allocations).
  at(out: RoadPoint, branch: number, hint: number, x: number, z: number): void;
}

const MAX_WALK = 40; // muestras
const REACH = 6; // m fuera del borde de la Pista donde todavía hay suelo
const JUNCTION = 90; // muestras de cada punta de una ruta B donde se busca solape con la principal

export function createRoadSurface(id: string, track: Track): RoadSurface {
  const grey = id === 'test-loop';
  const main = track.branches[0];
  const nMain = main.samples.length;
  // Empalmes: franja lateral de la principal tapada por el asfalto de una ruta B, y muestras de la ruta que la solapan.
  const lo = new Float32Array(nMain).fill(1);
  const hi = new Float32Array(nMain).fill(-1);
  const joins = track.branches.map((br) => new Uint8Array(br.samples.length));
  // Dónde hay borde a rayas: la misma regla que la malla.
  const index = buildRoadIndex(track);
  const edges = grey ? [] : track.branches.map((br, bi) => edgeCover(index, br, bi));
  const stripes = grey ? [] : track.branches.map((br, bi) => stripeSpans(index, br, bi, edges[bi]));
  const stripeUp = grey ? [] : track.branches.map((br, bi) => stripeLift(index, br, bi, edges[bi]));
  const tips = grey ? [] : track.branches.map((br, bi) => [tipSpan(index, br, bi, false), tipSpan(index, br, bi, true)]);
  for (let bi = 1; bi < track.branches.length; bi++) {
    const br = track.branches[bi];
    const n = br.samples.length;
    for (let k = 0; k < n; k++) {
      if (k > JUNCTION && k < n - 1 - JUNCTION) continue;
      const sm = br.samples[k];
      const c = Math.round((toMainS(br, sm.s) / main.length) * nMain);
      let best = 0;
      let bd = Infinity;
      for (let o = -60; o <= 60; o++) {
        const i = (((c + o) % nMain) + nMain) % nMain;
        const d = (main.samples[i].x - sm.x) ** 2 + (main.samples[i].z - sm.z) ** 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      const m = main.samples[best];
      const lat = (sm.x - m.x) * m.tz - (sm.z - m.z) * m.tx;
      const separate = Math.abs(lat) - sm.w / 2 > m.w / 2 || Math.abs(sm.y - (m.y - lat * Math.tan(m.bank))) > 0.5;
      if (separate) continue;
      joins[bi][k] = 1;
      for (let o = -1; o <= 1; o++) {
        const i = (best + o + nMain) % nMain;
        const empty = lo[i] > hi[i];
        lo[i] = empty ? lat - sm.w / 2 : Math.min(lo[i], lat - sm.w / 2);
        hi[i] = empty ? lat + sm.w / 2 : Math.max(hi[i], lat + sm.w / 2);
      }
    }
  }

  // `i`: muestra más cercana; `ip` e `iq`: puntas del tramo de malla que contiene el punto, y `u`, la fracción de ese tramo.
  function liftAt(br: Branch, bi: number, i: number, ip: number, iq: number, u: number, along: number, lat: number, w: number, x: number, z: number): number {
    const side = Math.abs(lat);
    if (grey) return side <= w / 2 ? GREY_ASPHALT : side <= w / 2 + GREY_CURB_W ? GREY_CURB : 0;
    const join = bi > 0 ? joins[bi][i] === 1 : lo[i] <= hi[i];
    let raise = branchRaise(bi);
    if (join) {
      // Al lado de la ruta, o pasada su punta, está la principal: la losa baja a ella en SEAM_W metros.
      const off = bi === 0 ? Math.max(0, lo[i] - lat, lat - hi[i]) : Math.max(0, side - w / 2, Math.abs(along) - 1);
      // En la principal la rampa termina antes de su propia raya.
      const room = bi === 0 ? w / 2 - STRIPE_W - (lat > hi[i] ? hi[i] : -lo[i]) : SEAM_W;
      raise = ROUTE_RAISE * Math.max(0, 1 - off / Math.max(0.02, Math.min(SEAM_W, room)));
    }
    const k = lat > 0 ? 0 : 1;
    const stripe = stripes[bi][k];
    if (side <= w / 2 && side >= w / 2 - STRIPE_W && stripe[ip * 2 + 1] > stripe[ip * 2] && u >= stripe[ip * 2] && u <= stripe[ip * 2 + 1]) raise = Math.max(raise, stripeUp[bi][k][ip] + (stripeUp[bi][k][iq] - stripeUp[bi][k][ip]) * u);
    if (i === 0 || i === br.samples.length - 1) {
      const tip = tips[bi][i === 0 ? 0 : 1];
      const inward = i === 0 ? along : -along;
      if (lat > tip[0] && lat < tip[1] && inward >= 0 && inward <= STRIPE_W) raise = Math.max(raise, branchRaise(bi) + STRIPE_RAISE);
    }
    for (let p = 0; p < track.pads.length; p++) {
      const pad = track.pads[p];
      if (pad.branch !== bi) continue;
      const dx = x - pad.x;
      const dz = z - pad.z;
      if (Math.abs(dx * pad.tx + dz * pad.tz) <= pad.len / 2 && Math.abs(dx * pad.tz - dz * pad.tx) <= pad.w / 2) return Math.max(raise, branchRaise(bi) + MARK_RAISE);
    }
    if (bi === 0 && side <= w / 2) {
      const s = br.samples[i].s + along;
      const fromLine = s > br.length / 2 ? s - br.length : s;
      if (fromLine >= -START_CELL / 2 && fromLine <= START_CELL * 1.5) return Math.max(raise, MARK_RAISE);
    }
    return raise;
  }

  return {
    at(out: RoadPoint, branch: number, hint: number, x: number, z: number): void {
      const bi = Math.max(0, Math.min(track.branches.length - 1, branch));
      const br = track.branches[bi];
      const n = br.samples.length;
      const ds = br.length / (br.closed ? n : n - 1);
      let i = Math.max(0, Math.min(n - 1, hint));
      let along = 0;
      for (let step = 0; step < MAX_WALK; step++) {
        const c = br.samples[i];
        along = (x - c.x) * c.tx + (z - c.z) * c.tz;
        const dir = along > ds * 0.55 ? 1 : along < -ds * 0.55 ? -1 : 0;
        if (dir === 0) break;
        const next = br.closed ? (i + dir + n) % n : i + dir;
        if (next < 0 || next >= n) break; // más allá de la punta de una ruta: sigue su pendiente
        i = next;
      }
      const sm = br.samples[i];
      const lat = (x - sm.x) * sm.tz - (z - sm.z) * sm.tx;
      // Tramo de malla que contiene el punto: de la muestra `p` a la `q`, con fracción `u`.
      const back = along < 0 && (br.closed || i > 0);
      const ip = back ? (i - 1 + n) % n : i;
      const iq = br.closed ? (ip + 1) % n : Math.min(n - 1, ip + 1);
      const p = br.samples[ip];
      const q = br.samples[iq];
      const u = back ? 1 + along / ds : along / ds;
      const t = Math.max(0, Math.min(1, u));
      const w = p.w + (q.w - p.w) * t;
      const tp = Math.tan(p.bank);
      const tq = Math.tan(q.bank);
      const cup = ((p.bowl ?? 0) + ((q.bowl ?? 0) - (p.bowl ?? 0)) * t) / ((w * w) / 4); // cauce en U
      let tb = tp + (tq - tp) * t;
      // Pendiente a lo largo, con la torsión del peralte: a `lat` m del eje, un peralte que cambia también sube o baja.
      const slope = ip === iq ? p.slope : p.slope - (lat * (tq - tp)) / ds;
      let y = p.y + (ip === iq ? along * p.slope : (q.y - p.y) * u) - lat * tb;
      if (ip !== iq && Math.abs(lat) <= w / 2) {
        // Sobre el asfalto, la altura exacta del triángulo dibujado (diagonal de -w en `p` a +w en `q`): con torsión, unos
        // centímetros distinta de la que usa la simulación.
        const v = lat / w + 0.5;
        const pr = p.y + (p.w / 2) * tp;
        const pl = p.y - (p.w / 2) * tp;
        const qr = q.y + (q.w / 2) * tq;
        const ql = q.y - (q.w / 2) * tq;
        y = u > v ? pr + u * (qr - pr) + v * (ql - qr) : pr + v * (pl - pr) + u * (ql - pl);
      }
      y += cup * lat * lat;
      tb -= 2 * cup * lat;
      out.lift = liftAt(br, bi, i, ip, iq, u, along, lat, w, x, z);
      out.y = y + out.lift;
      // Rampa con truco: la chapa tapa el asfalto y coincide con la superficie de la sim.
      const ramp = bi === 0 && track.ramps.length ? rampAt(track, sm.s + along, lat) : -1;
      let climb = 0;
      if (ramp >= 0) {
        const r = track.ramps[ramp];
        climb = r.h / (r.s1 - r.s0);
        out.lift = 0;
        out.y = y + climb * (sm.s + along - r.s0);
      }
      out.gx = (slope + climb) * sm.tx - tb * sm.tz;
      out.gz = (slope + climb) * sm.tz + tb * sm.tx;
      out.ok = grey || Math.abs(lat) <= w / 2 + REACH;
      // Como la malla: un tramo que toca el hueco no se dibuja.
      for (let h = 0; h < br.holes.length; h++) if (p.s + ds > br.holes[h][0] && p.s < br.holes[h][1]) out.ok = false;
    },
  };
}
