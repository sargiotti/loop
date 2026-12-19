// Manejo arcade del kart. Puro: sin three ni DOM, determinista, solo dt.
import type { Track } from './track';
import { queryTrack, START_INDEX } from './track';
import type { KartConfig } from './kartConfig';

export interface KartInput {
  throttle: 0 | 1;
  brake: 0 | 1;
  steer: number; // -1..1, + = izquierda
  drift: boolean; // botón de Derrape
}

export interface KartState {
  x: number;
  z: number;
  heading: number; // adelante = (sin heading, cos heading); heading creciente gira a la izquierda
  vx: number;
  vz: number;
  trackHint: number;
  drifting: boolean;
  driftDir: 0 | 1 | -1; // fija al entrar: + = izquierda (igual que steer)
  driftCharge: number; // s de carga acumulada (ponderada)
  driftLevel: number; // 0..3
  driftSlide: number; // rad: apertura visual suavizada (signo = driftDir), se suma al heading al renderizar
  driftLocked: boolean; // tras cancelar, no re-entra hasta soltar el botón
  boostTimeLeft: number; // s de Mini-turbo restantes
}

export const NO_INPUT: KartInput = { throttle: 0, brake: 0, steer: 0, drift: false };

const WALL_MARGIN = 4; // m más allá del borde de la Pista
const FULL_STEER_SPEED = 4; // m/s a partir de los que el giro es completo
const OFF_TRACK_DECEL = 14; // m/s² de frenado suave al pasar el borde
const STOP_EPS = 0.3; // m/s: por debajo, el freno pasa a marcha atrás
const DRIFT_STEER_MIN = 0.3; // |steer| mínimo para entrar al Derrape
const DRIFT_SLIDE_RATE = 10; // 1/s, suavizado de la apertura visual
const BOOST_FADE = 12; // m/s² de caída suave al terminar el Mini-turbo

export function createKart(track: Track): KartState {
  const s = track.samples[START_INDEX];
  return { x: s.x, z: s.z, heading: Math.atan2(s.tx, s.tz),
    vx: 0,
    vz: 0,
    trackHint: START_INDEX,
    drifting: false,
    driftDir: 0,
    driftCharge: 0,
    driftLevel: 0,
    driftSlide: 0,
    driftLocked: false,
    boostTimeLeft: 0,
  };
}

export function forwardSpeed(k: KartState): number {
  return k.vx * Math.sin(k.heading) + k.vz * Math.cos(k.heading);
}

function endDrift(k: KartState): void {
  k.drifting = false;
  k.driftDir = 0;
  k.driftCharge = 0;
  k.driftLevel = 0;
}

export function stepKart(k: KartState, input: KartInput, track: Track, cfg: KartConfig, dt: number): void {
  const halfWidth = track.width / 2;
  const q0 = queryTrack(track, k.x, k.z, k.trackHint);
  const offTrack = Math.abs(q0.lateral) > halfWidth;

  // Velocidad en el marco del kart (con el rumbo anterior).
  let fx = Math.sin(k.heading);
  let fz = Math.cos(k.heading);
  let vf = k.vx * fx + k.vz * fz;

  // Derrape: entrar, sostener, salir. La velocidad mínima mide el módulo (el kart patina de costado).
  const speed = Math.hypot(k.vx, k.vz);
  // Fuera de la Pista también se derrapa, con un mínimo más bajo (ahí el tope de velocidad es menor).
  const driftMin = offTrack ? cfg.driftMinSpeedOffTrack : cfg.driftMinSpeed;
  if (k.drifting) {
    if (!input.drift) {
      const lvl = k.driftLevel;
      if (lvl >= 1) k.boostTimeLeft = Math.max(k.boostTimeLeft, cfg.boostTime[lvl - 1]);
      endDrift(k);
    } else if (speed < driftMin) {
      endDrift(k);
      k.driftLocked = true; // cancelado: sin Mini-turbo
    }
  } else if (!input.drift) {
    k.driftLocked = false;
  } else if (!k.driftLocked && Math.abs(input.steer) > DRIFT_STEER_MIN && vf > 0 && speed > driftMin) {
    k.drifting = true;
    k.driftDir = input.steer > 0 ? 1 : -1;
    k.driftCharge = 0;
    k.driftLevel = 0;
  }

  if (k.drifting) {
    // Siempre gira hacia driftDir; steer regula cuánto (adentro = max, afuera = min).
    const inward = input.steer * k.driftDir; // -1..1
    const turn = cfg.driftTurnMin + (cfg.driftTurnMax - cfg.driftTurnMin) * ((inward + 1) / 2);
    k.heading += k.driftDir * turn * Math.max(0, Math.min(1, vf / FULL_STEER_SPEED)) * dt;
    k.driftCharge += dt * (inward >= 0 ? 1 + 0.5 * inward : 1 + 0.4 * inward);
    let lvl = 0;
    for (let i = 0; i < cfg.driftLevels.length; i++) if (k.driftCharge >= cfg.driftLevels[i]) lvl = i + 1;
    k.driftLevel = lvl;
  } else {
    // Giro: escala con la velocidad; en marcha atrás se invierte.
    const speedRatio = Math.min(1, Math.abs(vf) / cfg.maxSpeed);
    const lowSpeed = Math.min(1, Math.abs(vf) / FULL_STEER_SPEED);
    const steerScale = 1 + (cfg.steerAtMax - 1) * speedRatio;
    const dir = vf >= 0 ? 1 : -1;
    k.heading += input.steer * cfg.steerRate * steerScale * lowSpeed * dir * dt;
  }
  const slideTarget = k.drifting ? k.driftDir * cfg.driftVisualAngle : 0;
  k.driftSlide += (slideTarget - k.driftSlide) * (1 - Math.exp(-DRIFT_SLIDE_RATE * dt));
  fx = Math.sin(k.heading);
  fz = Math.cos(k.heading);

  // Re-proyectar la velocidad en el rumbo nuevo y amortiguar la lateral.
  vf = k.vx * fx + k.vz * fz;
  let vl = k.vx * fz - k.vz * fx; // eje izquierdo = (fz, -fx)
  if (k.drifting) {
    // En Derrape el agarre rota la velocidad hacia el rumbo (ángulo de deslizamiento que decae)
    // sin frenar el kart; equilibrio: ángulo = giro / driftGrip.
    const s = Math.hypot(vf, vl);
    const beta = Math.atan2(vl, vf) * Math.exp(-cfg.driftGrip * dt);
    vf = s * Math.cos(beta);
    vl = s * Math.sin(beta);
  } else {
    vl *= Math.exp(-cfg.grip * dt);
  }

  // Longitudinal.
  if (input.throttle) vf += cfg.accel * dt;
  if (input.brake) vf -= (vf > STOP_EPS ? cfg.brake : cfg.accel) * dt;
  // En Derrape el piso frena un poco más (driftDrag se suma al arrastre).
  vf -= vf * (cfg.drag + (k.drifting ? cfg.driftDrag : 0)) * dt;

  // Mini-turbo: empuja hacia maxSpeed + boostSpeed; al acabar, vuelve suave a maxSpeed.
  const boosting = k.boostTimeLeft > 0 && !offTrack;
  if (k.boostTimeLeft > 0) k.boostTimeLeft = Math.max(0, k.boostTimeLeft - dt);
  const boostTarget = cfg.maxSpeed + cfg.boostSpeed;
  if (boosting && vf < boostTarget) vf = Math.min(boostTarget, vf + cfg.boostAccel * dt);

  const cap = offTrack ? Math.min(cfg.maxSpeed, cfg.offTrackMaxSpeed) : boosting ? boostTarget : cfg.maxSpeed;
  if (vf > cap) vf = Math.max(cap, vf - (offTrack ? OFF_TRACK_DECEL : BOOST_FADE) * dt);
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
