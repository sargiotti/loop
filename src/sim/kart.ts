// Manejo arcade del kart. Puro: sin three ni DOM, determinista, solo dt.
import type { Track } from './track';
import { kartWallMargin, queryTrack, KART_HALF_W, START_INDEX } from './track';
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
  // Pistas 3D (B-02a).
  y: number; // altura del kart
  vy: number; // m/s vertical
  airborne: boolean; // en el aire: sin giro de Derrape, sin agarre
  airTime: number; // s en el aire (del salto en curso)
  branch: number; // rama de la Pista (0 = principal); trackHint es el índice de muestra en esa rama
  groundY: number; // altura del último suelo pisado (para detectar la caída al foso)
  safeBranch: number; // última muestra válida para reaparecer
  safeIndex: number;
  respawnTime: number; // s de penalización restantes (el kart queda quieto)
  respawnSpeed: number; // m/s con que sale al terminar la penalización (carrerilla de un salto)
}

export const NO_INPUT: KartInput = { throttle: 0, brake: 0, steer: 0, drift: false, item: false };

const FULL_STEER_SPEED = 4; // m/s a partir de los que el giro es completo
const IMPACT_DECAY = 35; // 1/s: el impact llega a ~0 en 0.2 s
const STOP_EPS = 0.3; // m/s: por debajo, el freno pasa a marcha atrás
const DRIFT_STEER_MIN = 0.3; // |steer| mínimo para entrar al Derrape
const DRIFT_SLIDE_RATE = 10; // 1/s, suavizado de la apertura visual
const BOOST_FADE = 12; // m/s² de caída suave al terminar el Mini-turbo
const TAKEOFF_EPS = 0.3; // m: cuánto tiene que caer el suelo bajo la trayectoria para despegar
const MAX_GROUND_STEP = 0.8; // m por paso: más que eso es un escalón, no una pendiente
const LAND_TOL = 0.8; // m: por debajo del borde de una plataforma que todavía se sube a ella
const RESPAWN_RUNUP = 1.15; // × velocidad de la puerta
const FALL_DEPTH = 3; // m bajo el último suelo: cayó al foso
const MIN_CLEAN_COS = Math.cos((30 * Math.PI) / 180); // aterrizaje alineado a la Pista
const MISALIGNED_KEEP = 0.8; // velocidad que queda tras un aterrizaje desalineado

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
    y: s.y,
    vy: 0,
    airborne: false,
    airTime: 0,
    branch: 0,
    groundY: s.y,
    safeBranch: 0,
    safeIndex: START_INDEX,
    respawnTime: 0,
    respawnSpeed: 0,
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

// Reaparece en la última muestra válida (estilo Lakitu): quieto, sin control durante cfg.respawnTime.
function respawn(k: KartState, track: Track, cfg: KartConfig): void {
  const br = track.branches[k.safeBranch] ?? track.branches[0];
  const sm = br.samples[Math.min(k.safeIndex, br.samples.length - 1)];
  k.x = sm.x;
  k.z = sm.z;
  k.y = sm.y;
  k.groundY = sm.y;
  k.heading = Math.atan2(sm.tx, sm.tz);
  k.branch = br === track.branches[0] ? 0 : track.branches.indexOf(br);
  k.trackHint = Math.min(k.safeIndex, br.samples.length - 1);
  k.vx = 0;
  k.vz = 0;
  k.vy = 0;
  k.airborne = false;
  k.airTime = 0;
  k.yawRate = 0;
  k.steerSmooth = 0;
  k.driftSlide = 0;
  k.boostTimeLeft = 0;
  k.boostExtra = 0;
  k.spinTime = 0;
  k.impact = 0;
  endDrift(k);
  k.respawnTime = cfg.respawnTime;
  k.respawnSpeed = br.gateSpeed * RESPAWN_RUNUP; // en una ruta con salto, sale ya a la velocidad de la puerta
}

// Respuesta a un muro: (nx, nz) = normal unitaria que apunta hacia el muro, (tx, tz) = su tangente.
function wallHit(k: KartState, cfg: KartConfig, nx: number, nz: number, tx: number, tz: number, fx: number, fz: number): void {
  const vn = k.vx * nx + k.vz * nz;
  if (vn <= 0) return;
  const spd = Math.hypot(k.vx, k.vz);
  const f = (1 + cfg.wallBounce) * vn;
  k.vx -= nx * f;
  k.vz -= nz * f;
  k.impact = Math.max(k.impact, vn);
  // Pérdida de velocidad ∝ sin²(ángulo): de refilón casi nada, de frente bastante.
  const sinA = Math.min(1, vn / Math.max(spd, 0.001));
  const loss = 1 - cfg.wallSpeedLoss * sinA * sinA;
  k.vx *= loss;
  k.vz *= loss;
  // El rumbo gira (poco) hacia la tangente de la pared para resbalar a lo largo; nunca más de 90° hacia ella.
  const ts = fx * tx + fz * tz >= 0 ? 1 : -1;
  let d = Math.atan2(ts * tx, ts * tz) - k.heading;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  k.heading += d * cfg.wallAlign;
}

export function stepKart(k: KartState, rawInput: KartInput, track: Track, cfg: KartConfig, dt: number): void {
  // Penalización de reaparición: quieto y sin control.
  if (k.respawnTime > 0) {
    k.respawnTime = Math.max(0, k.respawnTime - dt);
    k.vx = 0;
    k.vz = 0;
    k.vy = 0;
    if (k.respawnTime === 0 && k.respawnSpeed > 0) {
      k.vx = Math.sin(k.heading) * k.respawnSpeed;
      k.vz = Math.cos(k.heading) * k.respawnSpeed;
      k.respawnSpeed = 0;
    }
    k.accelLong = 0;
    k.offTrack = false;
    return;
  }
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
  const q0 = queryTrack(track, k.x, k.z, k.trackHint, k.branch, k.y);
  k.branch = q0.branch;
  const air = k.airborne;
  const halfWidth = q0.w / 2;
  const offTrack = !air && Math.abs(q0.lateral) > halfWidth;
  k.offTrack = offTrack;
  k.impact = k.impact < 0.01 ? 0 : k.impact * Math.exp(-IMPACT_DECAY * dt);
  k.steerSmooth += (input.steer - k.steerSmooth) * (1 - Math.exp(-cfg.steerInputRate * dt));

  // Velocidad en el marco del kart (con el rumbo anterior).
  let fx = Math.sin(k.heading);
  let fz = Math.cos(k.heading);
  let vf = k.vx * fx + k.vz * fz;
  const vf0 = vf;

  if (air) {
    // En el aire: sin Derrape, giro reducido, la velocidad horizontal no cambia (ni agarre ni arrastre).
    if (k.drifting) {
      endDrift(k);
      k.driftLocked = input.drift;
    } else if (!input.drift) {
      k.driftLocked = false;
    }
    const yawTarget = k.steerSmooth * cfg.steerRate * cfg.airSteer;
    k.yawRate += (yawTarget - k.yawRate) * (1 - Math.exp(-cfg.steerResponse * dt));
    if (spinning) k.yawRate = 0;
    k.heading += k.yawRate * dt;
    k.driftSlide += (0 - k.driftSlide) * (1 - Math.exp(-DRIFT_SLIDE_RATE * dt));
    if (k.boostTimeLeft > 0) k.boostTimeLeft = Math.max(0, k.boostTimeLeft - dt);
    if (k.boostTimeLeft === 0) k.boostExtra = 0;
    k.x += k.vx * dt;
    k.z += k.vz * dt;
    k.accelLong = 0;
    fx = Math.sin(k.heading);
    fz = Math.cos(k.heading);
  } else {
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

    // Peralte: doblar hacia el lado bajo da más agarre (menos deslizamiento hacia afuera); hacia el alto, menos.
    const gk = Math.max(0.4, 1 + cfg.bankGrip * Math.sin(q0.bank) * Math.max(-1, Math.min(1, k.yawRate)));

    // Re-proyectar la velocidad en el rumbo nuevo y amortiguar la lateral.
    vf = k.vx * fx + k.vz * fz;
    let vl = k.vx * fz - k.vz * fx; // eje izquierdo = (fz, -fx)
    if (k.drifting) {
      // En Derrape el agarre rota la velocidad hacia el rumbo (ángulo de deslizamiento que decae)
      // sin frenar el kart; equilibrio: ángulo = giro / driftGrip.
      const s = Math.hypot(vf, vl);
      const beta = Math.atan2(vl, vf) * Math.exp(-cfg.driftGrip * gk * dt);
      vf = s * Math.cos(beta);
      vl = s * Math.sin(beta);
    } else {
      vl *= Math.exp(-cfg.grip * gk * dt);
    }

    // Longitudinal.
    if (input.throttle) vf += cfg.accel * dt;
    if (input.brake) vf -= (vf > STOP_EPS ? cfg.brake : cfg.accel) * dt;
    // En Derrape el piso frena un poco más (driftDrag se suma al arrastre).
    vf -= vf * (cfg.drag + (k.drifting ? cfg.driftDrag : 0) + (spinning ? itemConfig.spinDrag : 0)) * dt;
    // Pendiente: la gravedad a lo largo del rumbo, atenuada por slopeFactor.
    const sf = q0.gx * fx + q0.gz * fz;
    vf -= ((cfg.gravity * cfg.slopeFactor * sf) / Math.sqrt(1 + sf * sf)) * dt;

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
  }

  // Pared invisible: el borde del kart (no su centro) toca la cara interior del muro visible.
  let q = queryTrack(track, k.x, k.z, q0.index, q0.branch, k.y);
  let pushed = false;
  k.trackHint = q.index;
  k.branch = q.branch;
  const limit = q.w / 2 + kartWallMargin(track);
  if (Math.abs(q.lateral) > limit) {
    pushed = true;
    const sm = track.branches[q.branch].samples[q.index];
    const nx = sm.tz; // normal izquierda
    const nz = -sm.tx;
    const sign = q.lateral > 0 ? 1 : -1;
    const push = (Math.abs(q.lateral) - limit) * sign;
    k.x -= nx * push;
    k.z -= nz * push;
    wallHit(k, cfg, nx * sign, nz * sign, sm.tx, sm.tz, fx, fz);
  }
  // Separadores (islas) de los empalmes: capsulas con la colisión igual a lo visible.
  for (const gore of track.gores) {
    const pts = gore.pts;
    for (let i = 0; i + 1 < pts.length || (pts.length === 1 && i === 0); i++) {
      const a = pts[i];
      const b = pts[Math.min(i + 1, pts.length - 1)];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const l2 = ex * ex + ez * ez;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((k.x - a.x) * ex + (k.z - a.z) * ez) / l2)) : 0;
      const cx = a.x + ex * t;
      const cz = a.z + ez * t;
      const dx = k.x - cx;
      const dz = k.z - cz;
      const d = Math.hypot(dx, dz);
      const hw = a.hw + (b.hw - a.hw) * t;
      // En la punta de una isla el radio crece con su semiancho (sin colisión invisible sobre el asfalto); el poste es entero.
      const need = hw + (gore.kind === 'post' ? KART_HALF_W : KART_HALF_W * Math.min(1, hw / 0.8));
      if (d >= need || Math.abs(a.y + (b.y - a.y) * t - k.y) > 2) continue;
      const ux = d > 1e-6 ? dx / d : 1;
      const uz = d > 1e-6 ? dz / d : 0;
      k.x += ux * (need - d);
      k.z += uz * (need - d);
      pushed = true;
      const el = Math.sqrt(l2);
      // Poste (sin dirección): la tangente es la perpendicular a la normal; el signo lo elige wallHit según el rumbo.
      wallHit(k, cfg, -ux, -uz, el > 0 ? ex / el : uz, el > 0 ? ez / el : -ux, fx, fz);
    }
  }
  if (pushed) {
    // Tras empujar contra una isla, vuelve a limitar contra el muro del borde.
    q = queryTrack(track, k.x, k.z, q.index, q.branch, k.y);
    const lim2 = q.w / 2 + kartWallMargin(track);
    if (Math.abs(q.lateral) > lim2) {
      const sm2 = track.branches[q.branch].samples[q.index];
      const sg = q.lateral > 0 ? 1 : -1;
      const pu = (Math.abs(q.lateral) - lim2) * sg;
      k.x -= sm2.tz * pu;
      k.z += sm2.tx * pu;
      q = queryTrack(track, k.x, k.z, q.index, q.branch, k.y);
    }
  } // el suelo bajo la posición ya corregida

  // Vertical: pegado al suelo, despegue (el suelo cae más rápido que la gravedad, o no hay suelo) y aterrizaje.
  const g = cfg.gravity;
  if (!k.airborne) {
    const yb = k.y + k.vy * dt - 0.5 * g * dt * dt; // trayectoria balística desde la velocidad vertical del suelo
    if (q.hole || (q.y < yb - TAKEOFF_EPS && q.branch === q0.branch && !pushed)) {
      k.airborne = true;
      k.airTime = 0;
      k.y = yb;
      k.vy -= g * dt;
      if (k.drifting) {
        endDrift(k);
        k.driftLocked = input.drift;
      }
    } else {
      // Velocidad vertical del suelo bajo el kart: por diferencia, salvo con un escalón (cambio de rama) o contra la
      // pared (el suelo se corrige a mano), donde se estima con el gradiente.
      const dy = q.y - k.y;
      k.vy = !pushed && q.branch === q0.branch && Math.abs(dy) <= MAX_GROUND_STEP ? dy / dt : q.gx * k.vx + q.gz * k.vz;
      k.y = q.y;
      k.groundY = q.y;
      if (!k.offTrack && track.branches[q.branch].samples[q.index].s <= track.branches[q.branch].safeUntil) {
        k.safeBranch = q.branch;
        k.safeIndex = q.index;
      }
    }
  } else {
    k.airTime += dt;
    const vyHit = k.vy;
    k.y += k.vy * dt - 0.5 * g * dt * dt;
    k.vy -= g * dt;
    if (!q.hole && k.y <= q.y && q.y - k.y <= LAND_TOL) {
      k.y = q.y;
      k.groundY = q.y;
      k.vy = 0;
      k.airborne = false;
      k.impact = Math.max(k.impact, Math.min(20, -vyHit) * 0.5);
      if (k.airTime >= cfg.landBoostMinAir) {
        const sm = track.branches[q.branch].samples[q.index];
        const along = Math.sin(k.heading) * sm.tx + Math.cos(k.heading) * sm.tz;
        if (along >= MIN_CLEAN_COS) {
          if (cfg.landBoost > 0) k.boostTimeLeft = Math.max(k.boostTimeLeft, cfg.boostTime[Math.min(2, cfg.landBoost - 1)]);
        } else {
          k.vx *= MISALIGNED_KEEP;
          k.vz *= MISALIGNED_KEEP;
        }
      }
    } else if ((k.y < k.groundY - FALL_DEPTH && (q.hole || q.y > k.y)) || k.y < -80) {
      respawn(k, track, cfg);
      return;
    }
  }

  // Pads de turbo: Mini-turbo al pisarlos (sin estar en el aire).
  if (!k.airborne) {
    for (const p of track.pads) {
      const dx = k.x - p.x;
      const dz = k.z - p.z;
      const along = dx * p.tx + dz * p.tz;
      const lat = dx * p.tz - dz * p.tx;
      if (Math.abs(along) <= p.len / 2 && Math.abs(lat) <= p.w / 2 && Math.abs(k.y - p.y) < 2.5) {
        k.boostTimeLeft = Math.max(k.boostTimeLeft, cfg.boostTime[Math.min(2, cfg.padBoost - 1)]);
      }
    }
  }
}
