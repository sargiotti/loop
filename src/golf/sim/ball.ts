// Física de la pelota (G-01): vuelo con aire y viento, pique, rodada, corriente, palmeras y copa. Paso fijo y sin azar.
import { clamp, MILL, YARD } from './hole';
import type { Hole, Surface, Walker } from './hole';

export const DT = 1 / 120;
export const BALL_R = 0.03;
export const CUP_R = 0.13; // m: más grande que la real, para que se vea y entre
const G = 9.8;
const DRAG = 0.0042; // 1/m
const WIND = 1.5; // cuánto más que en la realidad se siente el viento
const CURVE = 2.4; // m/s² de costado con el efecto a tope
const POLE_R = 0.025;
const POLE_H = 2.4;
const ABYSS = 7; // m: en los Hoyos de mesetas, a esta altura ya no se la sigue

// rebote, lo que conserva de velocidad al picar, y freno al rodar (en g)
export const GROUND: Record<Surface, { bounce: number; keep: number; roll: number }> = {
  tee: { bounce: 0.36, keep: 0.55, roll: 0.2 },
  green: { bounce: 0.3, keep: 0.5, roll: 0.075 },
  fringe: { bounce: 0.3, keep: 0.5, roll: 0.13 },
  fairway: { bounce: 0.36, keep: 0.55, roll: 0.2 },
  semi: { bounce: 0.29, keep: 0.47, roll: 0.42 },
  rough: { bounce: 0.2, keep: 0.38, roll: 0.75 },
  ice: { bounce: 0.4, keep: 0.72, roll: 0.07 }, // patina: sigue mucho más que en la calle
  sand: { bounce: 0.12, keep: 0.28, roll: 1.1 },
  bunker: { bounce: 0, keep: 0.08, roll: 2.6 },
  stream: { bounce: 0, keep: 0, roll: 9 },
  water: { bounce: 0, keep: 0, roll: 9 },
};

const STONE = { bounce: 0.5, keep: 0.72, roll: 0.04 };
const SLOPE = { bounce: 0.24, keep: 0.6, roll: 0.13 };

export type BallMode = 'air' | 'roll' | 'float' | 'rest' | 'holed' | 'lost';
export type BallEvent = { kind: 'bounce'; speed: number; surface: Surface } | { kind: 'tree' | 'stone' | 'sand' | 'pole' | 'splash' | 'cup' | 'lip' | 'bank' | 'abyss'; speed: number };
export interface Ball {
  mode: BallMode;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  top: number; // -1..1: efecto hacia adelante (+) o hacia atrás (-); se gasta en los piques
  side: number; // -1..1 (+ = derecha)
  t: number; // s desde el golpe
  drift: number; // avance por la corriente, 0..1
  at: number; // s del reloj del Hoyo al salir el golpe: dónde están las aspas mientras vuela
  trick: Trick | 0; // salió con front spin o backspin
}
export type Trick = 1 | -1; // golpe especial: 1 = front spin, -1 = backspin
export interface Wind { x: number; z: number } // m/s

export const createBall = (x: number, y: number, z: number): Ball => ({ mode: 'rest', x, y: y + BALL_R, z, vx: 0, vy: 0, vz: 0, top: 0, side: 0, t: 0, drift: 0, at: 0, trick: 0 });

const n = { x: 0, y: 1, z: 0 };

function fly(b: Ball, wind: Wind): void {
  const rx = b.vx - wind.x * WIND;
  const rz = b.vz - wind.z * WIND;
  const k = DRAG * Math.hypot(rx, b.vy, rz);
  const h = Math.hypot(b.vx, b.vz) || 1;
  const c = b.side * CURVE * Math.min(1, b.t / 1.2);
  b.vx += (-k * rx - (b.vz / h) * c) * DT;
  b.vz += (-k * rz + (b.vx / h) * c) * DT;
  b.vy += (-k * b.vy - G) * DT;
  b.x += b.vx * DT;
  b.y += b.vy * DT;
  b.z += b.vz * DT;
}

// Velocidad de salida para que, sin viento y en llano, pique a `carry` metros.
export function launchSpeed(carry: number, loft: number): number {
  const range = (v: number): number => {
    const b: Ball = { ...createBall(0, 0, 0), mode: 'air', vx: v * Math.cos(loft), vy: v * Math.sin(loft) };
    for (let i = 0; i < 3000 && b.y >= 0; i++) fly(b, { x: 0, z: 0 });
    return b.x;
  };
  let [lo, hi] = [0, 220];
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    range(mid) < carry ? (lo = mid) : (hi = mid);
  }
  return hi;
}
// Velocidad para que en un green llano ruede `d` metros.
export const puttSpeed = (d: number): number => Math.sqrt(2 * GROUND.green.roll * G * d);

// Contra un cilindro parado, mirando todo el tramo recorrido en el paso: a 30 m/s la pelota avanza 25 cm y se lo salteaba.
// Si toca, la deja en el punto de contacto y la rebota. `energy`: cuánta velocidad conserva.
function hitPost(b: Ball, from: { x: number; y: number; z: number }, x: number, z: number, r: number, base: number, top: number, energy: number): number {
  const [dx, dz] = [b.x - from.x, b.z - from.z];
  const [px, pz] = [from.x - x, from.z - z];
  const a = dx * dx + dz * dz;
  const half = px * dx + pz * dz;
  if (a < 1e-9 || half >= 0) return 0; // quieta o alejándose
  const c = px * px + pz * pz - r * r;
  const disc = half * half - a * c;
  if (disc < 0) return 0;
  const t = c <= 0 ? 0 : (-half - Math.sqrt(disc)) / a;
  if (t > 1) return 0;
  const y = from.y + (b.y - from.y) * t;
  if (y < base - 0.5 || y > top) return 0;
  const speed = Math.hypot(b.vx, b.vz);
  [b.x, b.y, b.z] = [from.x + dx * t, y, from.z + dz * t];
  const [nx, nz] = [(b.x - x) / r, (b.z - z) / r];
  const vn = Math.min(0, b.vx * nx + b.vz * nz);
  b.vx = (b.vx - 1.5 * vn * nx) * energy;
  b.vz = (b.vz - 1.5 * vn * nz) * energy;
  b.vy *= 0.6;
  return speed;
}

const SEEN_R = 0.045; // la pelota se dibuja un poco más grande que la real: los choques usan la que se ve
const PILLAR_R = 1.05; // m del fuste de una columna
function hitTrees(b: Ball, from: { x: number; y: number; z: number }, hole: Hole, emit: (e: BallEvent) => void): void {
  for (const p of hole.pillars) {
    if (Math.hypot(b.x - p.x, b.z - p.z) > 4) continue;
    const hit = hitPost(b, from, p.x, p.z, PILLAR_R + SEEN_R, p.y, p.y + p.h, 0.6);
    if (hit > 0.3) emit({ kind: 'stone', speed: hit });
  }
  for (const p of hole.blocks) {
    const d = Math.hypot(b.x - p.x, b.z - p.z);
    if (d > p.r + 1) continue;
    const kind = p.of;
    const soft = kind !== 'stone';
    if (d < p.r && from.y >= p.top && b.y < p.top) {
      // Cae arriba: pica y resbala hacia afuera, así nunca queda en el techo.
      const [nx, nz] = d > 0.05 ? [(b.x - p.x) / d, (b.z - p.z) / d] : [0, 1];
      emit({ kind, speed: Math.abs(b.vy) });
      const keep = soft ? 0.35 : 0.7;
      const out = Math.max(0, 2.5 - (b.vx * nx + b.vz * nz) * keep);
      Object.assign(b, { y: p.top + 0.01, vy: Math.max(1.2, -b.vy * (soft ? 0.12 : 0.35)), vx: b.vx * keep + nx * out, vz: b.vz * keep + nz * out });
      continue;
    }
    const hit = hitPost(b, from, p.x, p.z, p.r + SEEN_R, p.base, p.top, soft ? 0.25 : 0.6);
    if (hit > 0.3) emit({ kind, speed: hit });
  }
  for (const t of hole.trees) {
    const d = Math.hypot(b.x - t.x, b.z - t.z);
    if (d > t.r + 0.8) continue;
    const y = b.y - t.y;
    const trunk = 0.28 - 0.12 * clamp(y / t.h, 0, 1) + SEEN_R; // el tronco se afina hacia arriba
    const hit = hitPost(b, from, t.x, t.z, trunk, t.y, t.y + t.h, 0.45);
    if (hit > 0.3) emit({ kind: 'tree', speed: hit });
    if (hit || b.mode !== 'air') continue;
    if (hole.world === 'snow' ? y > 1 && d < t.r * (1 - (y - 1) / (t.h - 1)) : Math.hypot(d, (y - t.h) * 1.6) < t.r) {
      // La copa frena: la pelota cae cerca en vez de atravesarla.
      const speed = Math.hypot(b.vx, b.vy, b.vz);
      const k = Math.exp(-5.5 * DT);
      if (speed > 9 && b.t > 0.15) emit({ kind: 'tree', speed });
      b.vx *= k;
      b.vz *= k;
      b.vy *= k;
    }
  }
}

// Aspas de un molino: cuánto giraron a los `time` segundos. Ritmo fijo y sin azar, así el que mira puede elegir el momento.
export const millTurn = (every: number, time: number): number => (time / every) * Math.PI * 2;
function hitMills(b: Ball, from: { x: number; y: number; z: number }, hole: Hole, emit: (e: BallEvent) => void): void {
  for (const m of hole.mills) {
    const [nx, nz] = [Math.sin(m.turn), Math.cos(m.turn)];
    const [x, z] = [m.x + nx * MILL.front * m.size, m.z + nz * MILL.front * m.size];
    const [d0, d1] = [(from.x - x) * nx + (from.z - z) * nz, (b.x - x) * nx + (b.z - z) * nz];
    if (d0 * d1 > 0 || d0 === d1) continue; // no cruzó el plano donde giran
    const k = d0 / (d0 - d1);
    const [hx, hy, hz] = [from.x + (b.x - from.x) * k, from.y + (b.y - from.y) * k, from.z + (b.z - from.z) * k];
    const [u, v] = [(hx - x) * nz - (hz - z) * nx, hy - m.y]; // visto de frente: derecha y arriba
    if (Math.hypot(u, v) > (MILL.to + 1) * m.size) continue;
    const a = millTurn(m.every, b.at + b.t);
    for (let i = 0; i < 4; i++) {
      const [c, s] = [Math.cos(a + i * 1.5708), Math.sin(a + i * 1.5708)];
      const [across, along] = [(u * c - v * s) / m.size, (u * s + v * c) / m.size];
      if (across < -0.3 || across > MILL.wide + 0.1 || along < MILL.from || along > MILL.to) continue;
      const speed = Math.hypot(b.vx, b.vz);
      const w = (Math.PI * 2) / m.every; // la tela la frena y la empuja para donde va girando
      const vn = b.vx * nx + b.vz * nz;
      [b.x, b.y, b.z] = [from.x, from.y, from.z];
      const push = w * v * 0.6;
      b.vx = (b.vx - 1.3 * vn * nx) * 0.5 + push * nz;
      b.vz = (b.vz - 1.3 * vn * nz) * 0.5 - push * nx;
      b.vy = b.vy * 0.4 - w * u * 0.6;
      emit({ kind: 'tree', speed });
      return;
    }
  }
}

// Dónde está a los `time` segundos lo que se pasea, siempre al mismo paso. En las puntas de un cable entra y sale de la montaña.
export function walkerAt(w: Walker, time: number, out: { x: number; y: number; z: number; ahead: number }): void {
  const u = (((time / w.every + w.late) % 1) + 1) % 1;
  const k = u * (w.pts.length - 1);
  const i = Math.min(w.pts.length - 2, Math.floor(k));
  const [a, b] = [w.pts[i], w.pts[i + 1]];
  [out.x, out.y, out.z] = [a.x + (b.x - a.x) * (k - i), a.y + (b.y - a.y) * (k - i), a.z + (b.z - a.z) * (k - i)];
  out.ahead = Math.atan2(b.x - a.x, b.z - a.z);
}
const spot = { x: 0, y: 0, z: 0, ahead: 0 };
function hitWalkers(b: Ball, from: { x: number; y: number; z: number }, hole: Hole, emit: (e: BallEvent) => void): void {
  for (const w of hole.movers) {
    walkerAt(w, b.at + b.t, spot);
    if (Math.hypot(b.x - spot.x, b.z - spot.z) > w.r + 1) continue;
    const hit = hitPost(b, from, spot.x, spot.z, w.r + SEEN_R, spot.y, spot.y + w.h, 0.5);
    if (hit > 0.3) emit({ kind: w.kind === 'gondola' ? 'stone' : 'tree', speed: hit });
  }
}

// Pared de una meseta: venía por el vacío y ahora está adentro de la piedra. Rebota hacia afuera y sigue cayendo.
function hitCliff(b: Ball, from: { x: number; y: number; z: number }, hole: Hole, emit: (e: BallEvent) => void): void {
  if (hole.field('land', b.x, b.z) > 0 || hole.field('land', from.x, from.z) <= 0 || b.y > hole.top(b.x, b.z) - 0.1) return;
  const e = 0.6;
  let nx = hole.field('land', from.x + e, from.z) - hole.field('land', from.x - e, from.z);
  let nz = hole.field('land', from.x, from.z + e) - hole.field('land', from.x, from.z - e);
  const l = Math.hypot(nx, nz) || 1;
  [nx, nz] = [nx / l, nz / l];
  const speed = Math.hypot(b.vx, b.vz);
  const vn = Math.min(0, b.vx * nx + b.vz * nz);
  [b.x, b.y, b.z] = [from.x, from.y, from.z];
  b.vx = (b.vx - 1.45 * vn * nx) * 0.6 + nx * 0.4;
  b.vz = (b.vz - 1.45 * vn * nz) * 0.6 + nz * 0.4;
  b.vy *= 0.8;
  if (speed > 0.3) emit({ kind: 'stone', speed });
}

function hitPole(b: Ball, from: { x: number; y: number; z: number }, hole: Hole, emit: (e: BallEvent) => void): void {
  if (Math.hypot(b.vx, b.vz) < 3) return; // despacio entra a la copa: el mástil no molesta
  const { x, y, z } = hole.pin;
  const speed = hitPost(b, from, x, z, POLE_R + SEEN_R, y, y + POLE_H, 0.25);
  if (speed) emit({ kind: 'pole', speed });
}

// Hasta qué velocidad entra: tiene que caer media pelota mientras cruza la copa. Por el medio cruza más que por el borde.
export const cupSpeed = (off: number): number => 2 * Math.sqrt(Math.max(0, CUP_R * CUP_R - off * off)) * Math.sqrt(G / (2 * SEEN_R));

const from = { x: 0, y: 0, z: 0 };
export function stepBall(b: Ball, hole: Hole, wind: Wind, emit: (e: BallEvent) => void): void {
  if (b.mode === 'rest' || b.mode === 'holed' || b.mode === 'lost') return;
  b.t += DT;
  if (b.mode === 'float') return drift(b, hole, emit);

  if (b.mode === 'air') {
    [from.x, from.y, from.z] = [b.x, b.y, b.z];
    fly(b, wind);
    if (hole.mesa && !hole.def.place) hitCliff(b, from, hole, emit);
    hitTrees(b, from, hole, emit);
    if (hole.mills.length) hitMills(b, from, hole, emit);
    if (hole.movers.length) hitWalkers(b, from, hole, emit);
    hitPole(b, from, hole, emit);
  }
  const s = hole.surface(b.x, b.z);
  const ground = hole.height(b.x, b.z);
  if (s === 'water' && b.y < (hole.def.place ? ground + BALL_R : hole.mesa ? ABYSS : BALL_R) + 1e-6) {
    b.mode = 'lost';
    emit({ kind: hole.mesa ? 'abyss' : 'splash', speed: Math.hypot(b.vx, b.vy, b.vz) });
    return;
  }
  if (s === 'stream') {
    const near = nearestStream(hole, b.x, b.z);
    if (b.y < near.y + BALL_R) {
      emit({ kind: 'splash', speed: Math.hypot(b.vx, b.vy, b.vz) });
      b.mode = 'float';
      b.drift = near.u;
      b.vx = b.vy = b.vz = 0;
      return;
    }
  }
  // En la montaña lo empinado manda: la piedra devuelve la pelota, y en una ladera de nieve resbala hasta abajo.
  let mat = GROUND[s];
  if (hole.world === 'snow' && s !== 'green' && s !== 'ice') {
    hole.normal(b.x, b.z, n);
    if (n.y < 0.62) mat = STONE;
    else if (n.y < 0.87) mat = SLOPE;
  }
  const dPin = Math.hypot(b.x - hole.pin.x, b.z - hole.pin.z);

  if (b.mode === 'air') {
    if (b.y > ground + BALL_R) return;
    hole.normal(b.x, b.z, n);
    b.y = ground + BALL_R;
    const vn = b.vx * n.x + b.vy * n.y + b.vz * n.z;
    if (vn >= 0) return;
    // Cae directo adentro.
    if (dPin < CUP_R && Math.hypot(b.vx, b.vz) < 9) return holeOut(b, hole, emit);
    let [tx, ty, tz] = [b.vx - n.x * vn, b.vy - n.y * vn, b.vz - n.z * vn];
    const vt = Math.hypot(tx, ty, tz) || 1e-6;
    // El pasto le saca más a la que llega rápida y rasante; el efecto agrega o quita según lo fuerte que pica.
    const keep = mat.keep / (1 + vt / 60);
    const top = b.trick && s === 'ice' ? clamp(b.top, -1, 1) : b.top; // en el hielo el golpe especial no agarra más que el efecto común
    const grip = mat.keep * Math.min(9, -vn) * (top > 0 ? 0.42 : 0.62) * top;
    const after = clamp(vt * keep + grip, s === 'green' || s === 'fringe' ? -3.2 : -0.6, 60);
    tx *= after / vt;
    ty *= after / vt;
    tz *= after / vt;
    b.top *= b.trick && after < 0 ? -0.42 : 0.42; // el backspin la dio vuelta: ahora va para atrás y el mismo efecto la empuja
    b.side *= 0.2;
    const up = -vn * mat.bounce * (1 - Math.min(0.45, -vn / 60));
    emit(mat === STONE ? { kind: 'stone', speed: -vn } : { kind: 'bounce', speed: -vn, surface: s });
    if (up < 0.75) {
      b.mode = 'roll';
      [b.vx, b.vy, b.vz] = [tx, ty, tz];
    } else [b.vx, b.vy, b.vz] = [tx + n.x * up, ty + n.y * up, tz + n.z * up];
    return;
  }

  // Rodando
  hole.normal(b.x, b.z, n);
  const speed = Math.hypot(b.vx, b.vz);
  if (dPin < CUP_R) {
    const side = (b.vx * (hole.pin.z - b.z) - b.vz * (hole.pin.x - b.x)) / (speed || 1); // a cuánto del centro va a cruzar
    if (speed < Math.max(0.45, cupSpeed(side))) return holeOut(b, hole, emit);
    if (b.drift === 0) {
      b.drift = 1; // pasó por encima: una sola corbata por golpe
      const a = (side / CUP_R) * 0.6; // el borde la dobla hacia el centro
      [b.vx, b.vz] = [(b.vx * Math.cos(a) - b.vz * Math.sin(a)) * 0.85, (b.vx * Math.sin(a) + b.vz * Math.cos(a)) * 0.85];
      emit({ kind: 'lip', speed });
    }
  }
  const gx = (n.x * n.y * G * 5) / 7;
  const gz = (n.z * n.y * G * 5) / 7;
  const brake = mat.roll * G * DT;
  if (speed < brake + 0.012 && Math.hypot(gx, gz) < mat.roll * G) {
    b.vx = b.vz = b.vy = 0;
    b.mode = 'rest';
    b.y = ground + BALL_R;
    return;
  }
  const f = Math.max(0, 1 - brake / Math.max(speed, 1e-6));
  b.vx = b.vx * f + gx * DT;
  b.vz = b.vz * f + gz * DT;
  [from.x, from.y, from.z] = [b.x, b.y, b.z];
  b.x += b.vx * DT;
  b.z += b.vz * DT;
  hitTrees(b, from, hole, emit);
  if (hole.movers.length) hitWalkers(b, from, hole, emit);
  hitPole(b, from, hole, emit);
  const next = hole.height(b.x, b.z);
  const fall = b.y - BALL_R - next;
  if (fall > 0.06 + speed * DT * 0.6) {
    b.mode = 'air'; // saltó de un borde
    b.vy = -(b.vx * n.x + b.vz * n.z) / n.y;
  } else {
    b.vy = (next + BALL_R - b.y) / DT;
    b.y = next + BALL_R;
  }
}

// La corriente la lleva río abajo. Al pasar frente al banco de arena la deja ahí; si cayó más abajo, se va al mar.
function drift(b: Ball, hole: Hole, emit: (e: BallEvent) => void): void {
  const path = hole.streamPath;
  const { bank, speed } = hole.def.stream!;
  const [bx, bz] = [bank[0] * YARD, -bank[1] * YARD];
  const stop = nearestStream(hole, bx, bz).u;
  const beach = b.drift >= stop && b.drift < stop + 0.06;
  const i = Math.min(path.length - 2, Math.floor(b.drift * (path.length - 1)));
  const [a, c] = [path[i], path[i + 1]];
  const len = Math.hypot(c.x - a.x, c.z - a.z) || 1;
  if (beach) {
    // Se arrima a la orilla, cada vez más despacio
    const d = Math.hypot(bx - b.x, bz - b.z);
    const step = Math.min(d, clamp(d * 0.9, 0.5, speed) * DT);
    b.x += ((bx - b.x) / (d || 1)) * step;
    b.z += ((bz - b.z) / (d || 1)) * step;
    if (d < 0.05) {
      b.mode = 'rest';
      b.y = hole.height(b.x, b.z) + BALL_R;
      return emit({ kind: 'bank', speed: 0 });
    }
  } else {
    b.drift = Math.min(1, b.drift + (speed * DT) / len / (path.length - 1));
    const u = b.drift * (path.length - 1) - i;
    const k = 1 - Math.exp(-1.4 * DT); // de a poco hacia el medio
    b.x += (a.x + (c.x - a.x) * u - b.x) * k + ((c.x - a.x) / len) * speed * DT;
    b.z += (a.z + (c.z - a.z) * u - b.z) * k + ((c.z - a.z) / len) * speed * DT;
    if (b.drift >= 1) b.mode = 'lost';
  }
  b.y = Math.max(a.y, hole.height(b.x, b.z)) + BALL_R + 0.02 * Math.sin(b.t * 5);
}

function holeOut(b: Ball, hole: Hole, emit: (e: BallEvent) => void): void {
  b.mode = 'holed';
  [b.x, b.y, b.z] = [hole.pin.x, hole.pin.y - 0.1, hole.pin.z];
  emit({ kind: 'cup', speed: Math.hypot(b.vx, b.vz) });
}

function nearestStream(hole: Hole, x: number, z: number): { u: number; y: number } {
  let [best, at] = [Infinity, 0];
  hole.streamPath.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < best) [best, at] = [d, i];
  });
  return { u: at / (hole.streamPath.length - 1), y: hole.streamPath[at].y };
}
