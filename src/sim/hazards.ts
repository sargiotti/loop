// Peligros que cruzan la Pista (R-01): la campana que se hamaca y el camión de reparto. Puro: su lugar sale solo del reloj
// de la Carrera, así que la sim, los Bots y el dibujo de cada navegador (también el de un Invitado) ven lo mismo.
import { applySpin, itemConfig } from './items';
import type { KartState } from './kart';
import type { Hazard, Track } from './track';

export const BELL = {
  pivot: 14.5, // m del suelo al punto de colgado
  rope: 12.4, // m del punto de colgado al centro de la campana
  radius: 1.7, // m
  half: 1.7, // m, semialto
  swing: 0.6, // rad de cada lado: en las puntas (7 m) pasa por encima de los karts
  period: 4.6, // s de ida y vuelta
};
export const TRUCK = {
  half: 2.7, // m, semilargo (cruza de frente)
  halfW: 1.15, // m
  height: 2.6, // m
  speed: 8.5, // m/s
  warn: 1.4, // s de luces antes de asomar
  period: 7, // s entre un cruce y el siguiente
  hide: 5.5, // m desde el borde de la Pista hasta el centro del camión guardado
};
const KART_R = 0.8; // m
const KART_TALL = 1.3; // m
const PUSH_RATE = 15; // m/s: lo más rápido que un Peligro saca a un kart de adentro (sumado a lo que el kart empuja)
const RELEASE = 60; // m/s²: con cuánto recupera su velocidad cuando el Peligro le deja paso
const HIT_KEEP = 0.8; // velocidad que queda tras el golpe: el resto lo cobra el Trompo, como con una Tuerca
const KNOCK = 0.35; // fracción de la velocidad del Peligro que se lleva el kart

export interface HazardPose {
  lat: number; // m, lateral del centro (+ = izquierda)
  y: number; // m del suelo a la parte de abajo
  vLat: number; // m/s
  angle: number; // rad de la campana (+ = hacia la izquierda)
  dir: 1 | -1; // hacia dónde cruza el camión
  out: boolean; // está en juego (el camión guardado no)
  warn: boolean; // luces de aviso
}
export const createHazardPose = (): HazardPose => ({ lat: 0, y: 0, vLat: 0, angle: 0, dir: 1, out: false, warn: false });

// Dónde está el Peligro a los `t` s de Carrera. Escribe en `out` (sin allocations).
export function hazardAt(h: Hazard, t: number, out: HazardPose): HazardPose {
  if (h.kind === 'bell') {
    const w = (2 * Math.PI) / BELL.period;
    const a = BELL.swing * Math.sin(w * t);
    out.angle = a;
    out.lat = BELL.rope * Math.sin(a);
    out.y = BELL.pivot - BELL.rope * Math.cos(a) - BELL.half;
    out.vLat = BELL.rope * Math.cos(a) * BELL.swing * w * Math.cos(w * t);
    out.dir = out.vLat >= 0 ? 1 : -1;
    out.out = true;
    out.warn = false;
    return out;
  }
  const n = Math.floor(t / TRUCK.period);
  const u = t - n * TRUCK.period;
  const reach = h.half + TRUCK.hide;
  const run = Math.max(0, u - TRUCK.warn) * TRUCK.speed;
  out.dir = n % 2 === 0 ? 1 : -1;
  out.angle = 0;
  out.y = 0;
  out.lat = out.dir * Math.min(reach, run - reach);
  out.out = run > 0 && run < reach * 2;
  out.vLat = out.out ? out.dir * TRUCK.speed : 0;
  out.warn = run < reach * 2;
  return out;
}

const pose = createHazardPose();

// Golpes de este paso: Trompo, y el kart queda atajado hasta que el Peligro le deja paso.
export function stepHazards(karts: KartState[], track: Track, t: number, dt: number): void {
  if (track.hazards.length === 0) return;
  for (const k of karts) {
    if (k.branch !== 0 || k.respawnTime > 0) {
      k.held = 0;
      continue;
    }
    let near = track.hazards[0];
    let touched = false;
    for (const h of track.hazards) {
      if (Math.hypot(k.x - h.x, k.z - h.z) < Math.hypot(k.x - near.x, k.z - near.z)) near = h;
      hazardAt(h, t, pose);
      if (pose.out && collide(k, h, dt)) touched = true;
    }
    if (k.held !== 0) release(k, near, dt, touched);
  }
}

// Choque de un kart con el Peligro que está en `pose`. true si lo tocó.
function collide(k: KartState, h: Hazard, dt: number): boolean {
  const dx = k.x - h.x;
  const dz = k.z - h.z;
  const along = dx * h.tx + dz * h.tz;
  if (Math.abs(along) > 5) return false;
  const lat = dx * h.tz - dz * h.tx - pose.lat;
  const above = k.y - h.y;
  const bell = h.kind === 'bell';
  if (above + KART_TALL < pose.y || above > pose.y + (bell ? BELL.half * 2 : TRUCK.height)) return false;
  // Normal de salida en el marco de la Pista: la campana es redonda; el camión empuja siempre a lo largo de la
  // Pista, para no aplastar a nadie contra el muro.
  let na: number;
  let nl = 0;
  let depth: number;
  if (bell) {
    const d = Math.hypot(along, lat);
    depth = BELL.radius + KART_R - d;
    na = d > 0.01 ? along / d : -1;
    nl = d > 0.01 ? lat / d : 0;
  } else {
    if (Math.abs(lat) >= TRUCK.half + KART_R) return false;
    depth = TRUCK.halfW + KART_R - Math.abs(along);
    na = along > 0 ? 1 : -1;
  }
  if (depth <= 0) return false;
  const fresh = applySpin(k);
  const nx = h.tx * na + h.tz * nl;
  const nz = h.tz * na - h.tx * nl;
  const push = Math.min(depth, PUSH_RATE * dt);
  k.x += nx * push;
  k.z += nz * push;
  // Lo frena en serio (si no, la cámara sigue de largo y lo atraviesa), pero la velocidad que traía queda guardada.
  const vn = k.vx * nx + k.vz * nz;
  if (vn < 0) {
    const ahead = (k.vx * h.tx + k.vz * h.tz) * (fresh ? HIT_KEEP : 1);
    if (Math.abs(ahead) > Math.abs(k.held)) k.held = ahead;
    k.vx -= nx * vn;
    k.vz -= nz * vn;
  }
  if (fresh) {
    k.impact = Math.max(k.impact, -vn);
    k.vx += h.tz * pose.vLat * KNOCK;
    k.vz -= h.tx * pose.vLat * KNOCK;
  }
  return true;
}

// Devuelve la velocidad guardada, a lo largo de la Pista. En el Trompo se gasta igual que la de cualquier kart.
function release(k: KartState, h: Hazard, dt: number, touched: boolean): void {
  if (k.spinTime > 0) k.held -= k.held * itemConfig.spinDrag * dt;
  if (touched) return;
  const dir = Math.sign(k.held);
  const lack = Math.abs(k.held) - dir * (k.vx * h.tx + k.vz * h.tz);
  const add = Math.min(lack, RELEASE * dt);
  if (add <= 0 || add === lack) k.held = 0;
  if (add <= 0) return;
  k.vx += h.tx * dir * add;
  k.vz += h.tz * dir * add;
}
