// Manejo arcade del kart. Puro: sin three ni DOM, determinista, solo dt.
import type { Track } from './track';
import { queryTrack, START_INDEX, WALL_MARGIN } from './track';
import type { KartConfig } from './kartConfig';
import { itemConfig } from './items';

export interface KartInput {
  throttle: 0 | 1;
  brake: 0 | 1;
  steer: number; // -1..1, + = izquierda
  drift: boolean; // botón de Derrape
  item: boolean; // botón de Ítem (se usa en el flanco de subida)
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
  boostExtra: number; // m/s sobre maxSpeed del Nitro en curso (0 = solo Mini-turbo)
  yawRate: number; // rad/s: giro real del rumbo (se acerca al pedido con inercia)
  steerSmooth: number; // -1..1: dirección ya suavizada (la que ven ruedas y volante)
  impact: number; // m/s de la componente normal del último choque; decae a 0 en ~0.2 s
  accelLong: number; // m/s²: aceleración longitudinal del último paso (para el render)
  offTrack: boolean; // fuera de la Pista en el último paso
  spinTime: number; // s de Trompo restantes (sin control; el giro es solo visual)
  spinImmune: number; // s de inmunidad al Trompo tras terminar uno
}

export const NO_INPUT: KartInput = { throttle: 0, brake: 0, steer: 0, drift: false, item: false };

const FULL_STEER_SPEED = 4; // m/s a partir de los que el giro es completo
const IMPACT_DECAY = 35; // 1/s: el impact llega a ~0 en 0.2 s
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
    boostExtra: 0,
    yawRate: 0,
    steerSmooth: 0,
    impact: 0,
    accelLong: 0,
    offTrack: false,
    spinTime: 0,
    spinImmune: 0,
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

export function stepKart(k: KartState, rawInput: KartInput, track: Track, cfg: KartConfig, dt: number): void {
  // Trompo: se ignora el input, se corta Derrape y Mini-turbo; al terminar, inmunidad breve.
  const spinning = k.spinTime > 0;
  const input = spinning ? NO_INPUT : rawInput;
  if (spinning) {
    endDrift(k);
    k.boostTimeLeft = 0;
    k.boostExtra = 0;
    k.spinTime = Math.max(0, k.spinTime - dt);
    if (k.spinTime === 0) k.spinImmune = itemConfig.spinImmune;
  } else if (k.spinImmune > 0) {
    k.spinImmune = Math.max(0, k.spinImmune - dt);
  }
  const halfWidth = track.width / 2;
  const q0 = queryTrack(track, k.x, k.z, k.trackHint);
  const offTrack = Math.abs(q0.lateral) > halfWidth;
  k.offTrack = offTrack;
  k.impact = k.impact < 0.01 ? 0 : k.impact * Math.exp(-IMPACT_DECAY * dt);
  k.steerSmooth += (input.steer - k.steerSmooth) * (1 - Math.exp(-cfg.steerInputRate * dt));

  // Velocidad en el marco del kart (con el rumbo anterior).
  let fx = Math.sin(k.heading);
  let fz = Math.cos(k.heading);
  let vf = k.vx * fx + k.vz * fz;
  const vf0 = vf;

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

  let yawTarget = 0;
  if (k.drifting) {
    // Siempre gira hacia driftDir; steer regula cuánto (adentro = max, afuera = min).
    const inward = k.steerSmooth * k.driftDir; // -1..1
    const turn = cfg.driftTurnMin + (cfg.driftTurnMax - cfg.driftTurnMin) * ((inward + 1) / 2);
    yawTarget = k.driftDir * turn * Math.max(0, Math.min(1, vf / FULL_STEER_SPEED));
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
    yawTarget = k.steerSmooth * cfg.steerRate * steerScale * lowSpeed * dir;
  }
  // Inercia de giro: el giro real se acerca al pedido (más rápido al crecer que al soltar).
  const growing = Math.abs(yawTarget) > Math.abs(k.yawRate) && yawTarget * k.yawRate >= 0;
  k.yawRate += (yawTarget - k.yawRate) * (1 - Math.exp(-(growing ? cfg.steerResponse : cfg.steerRelease) * dt));
  if (spinning) k.yawRate = 0; // el rumbo no cambia en Trompo
  k.heading += k.yawRate * dt;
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
  vf -= vf * (cfg.drag + (k.drifting ? cfg.driftDrag : 0) + (spinning ? itemConfig.spinDrag : 0)) * dt;

  // Mini-turbo: empuja hacia maxSpeed + boostSpeed; al acabar, vuelve suave a maxSpeed.
  const boosting = k.boostTimeLeft > 0 && !offTrack;
  if (k.boostTimeLeft > 0) k.boostTimeLeft = Math.max(0, k.boostTimeLeft - dt);
  if (k.boostTimeLeft === 0) k.boostExtra = 0;
  const boostTarget = cfg.maxSpeed + Math.max(cfg.boostSpeed, k.boostExtra);
  if (boosting && vf < boostTarget) vf = Math.min(boostTarget, vf + cfg.boostAccel * dt);

  const cap = offTrack ? Math.min(cfg.maxSpeed, cfg.offTrackMaxSpeed) : boosting ? boostTarget : cfg.maxSpeed;
  if (vf > cap) vf = Math.max(cap, vf - (offTrack ? cfg.offTrackDecel : BOOST_FADE) * dt);
  if (vf < -cfg.reverseMax) vf = -cfg.reverseMax;

  k.vx = fx * vf + fz * vl;
  k.vz = fz * vf - fx * vl;
  k.x += k.vx * dt;
  k.z += k.vz * dt;
  k.accelLong = dt > 0 ? (vf - vf0) / dt : 0;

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
      const spd = Math.hypot(k.vx, k.vz);
      const f = (1 + cfg.wallBounce) * vn;
      k.vx -= nx * f;
      k.vz -= nz * f;
      k.impact = Math.max(k.impact, Math.abs(vn));
      // Pérdida de velocidad según el ángulo: de refilón casi nada, de frente bastante.
      const loss = 1 - cfg.wallSpeedLoss * Math.min(1, Math.abs(vn) / Math.max(spd, 0.001));
      k.vx *= loss;
      k.vz *= loss;
      // El rumbo gira hacia la tangente de la pared para resbalar a lo largo.
      const ts = fx * sm.tx + fz * sm.tz >= 0 ? 1 : -1;
      let d = Math.atan2(ts * sm.tx, ts * sm.tz) - k.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      k.heading += d * cfg.wallAlign;
    }
  }
}
