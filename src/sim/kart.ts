// Manejo arcade del kart. Puro: sin three ni DOM, determinista, solo dt.
import type { Track } from './track';
import { queryTrack, START_INDEX } from './track';
import type { KartConfig } from './kartConfig';

export interface KartInput {
  throttle: 0 | 1;
  brake: 0 | 1;
  steer: number; // -1..1, + = izquierda
  drift: boolean; // se usa en H1-03
}

export interface KartState {
  x: number;
  z: number;
  heading: number; // adelante = (sin heading, cos heading); heading creciente gira a la izquierda
  vx: number;
  vz: number;
  trackHint: number;
}

export const NO_INPUT: KartInput = { throttle: 0, brake: 0, steer: 0, drift: false };

const WALL_MARGIN = 4; // m más allá del borde de la Pista
const FULL_STEER_SPEED = 4; // m/s a partir de los que el giro es completo
const OFF_TRACK_DECEL = 14; // m/s² de frenado suave al pasar el borde
const STOP_EPS = 0.3; // m/s: por debajo, el freno pasa a marcha atrás

export function createKart(track: Track): KartState {
  const s = track.samples[START_INDEX];
  return { x: s.x, z: s.z, heading: Math.atan2(s.tx, s.tz), vx: 0, vz: 0, trackHint: START_INDEX };
}

export function forwardSpeed(k: KartState): number {
  return k.vx * Math.sin(k.heading) + k.vz * Math.cos(k.heading);
}

export function stepKart(k: KartState, input: KartInput, track: Track, cfg: KartConfig, dt: number): void {
  const halfWidth = track.width / 2;
  const q0 = queryTrack(track, k.x, k.z, k.trackHint);
  const offTrack = Math.abs(q0.lateral) > halfWidth;

  // Velocidad en el marco del kart (con el rumbo anterior).
  let fx = Math.sin(k.heading);
  let fz = Math.cos(k.heading);
  let vf = k.vx * fx + k.vz * fz;

  // Giro: escala con la velocidad; en marcha atrás se invierte.
  const speedRatio = Math.min(1, Math.abs(vf) / cfg.maxSpeed);
  const lowSpeed = Math.min(1, Math.abs(vf) / FULL_STEER_SPEED);
  const steerScale = 1 + (cfg.steerAtMax - 1) * speedRatio;
  const dir = vf >= 0 ? 1 : -1;
  k.heading += input.steer * cfg.steerRate * steerScale * lowSpeed * dir * dt;
  fx = Math.sin(k.heading);
  fz = Math.cos(k.heading);

  // Re-proyectar la velocidad en el rumbo nuevo y amortiguar la lateral.
  vf = k.vx * fx + k.vz * fz;
  let vl = k.vx * fz - k.vz * fx; // eje izquierdo = (fz, -fx)
  vl *= Math.exp(-cfg.grip * dt);

  // Longitudinal.
  if (input.throttle) vf += cfg.accel * dt;
  if (input.brake) vf -= (vf > STOP_EPS ? cfg.brake : cfg.accel) * dt;
  vf -= vf * cfg.drag * dt;

  const cap = offTrack ? Math.min(cfg.maxSpeed, cfg.offTrackMaxSpeed) : cfg.maxSpeed;
  if (vf > cap) vf = Math.max(cap, vf - (offTrack ? OFF_TRACK_DECEL : cfg.brake) * dt);
  if (vf < -cfg.reverseMax) vf = -cfg.reverseMax;

  k.vx = fx * vf + fz * vl;
  k.vz = fz * vf - fx * vl;
  k.x += k.vx * dt;
  k.z += k.vz * dt;

  // Pared invisible.
  const q = queryTrack(track, k.x, k.z, q0.index);
  k.trackHint = q.index;
  const limit = halfWidth + WALL_MARGIN;
  if (Math.abs(q.lateral) > limit) {
    const sm = track.samples[q.index];
    const nx = sm.tz; // normal izquierda
    const nz = -sm.tx;
    const sign = q.lateral > 0 ? 1 : -1;
    const push = (Math.abs(q.lateral) - limit) * sign;
    k.x -= nx * push;
    k.z -= nz * push;
    const vn = k.vx * nx + k.vz * nz;
    if (vn * sign > 0) {
      const f = (1 + cfg.wallBounce) * vn;
      k.vx -= nx * f;
      k.vz -= nz * f;
    }
  }
}
