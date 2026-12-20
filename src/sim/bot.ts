// Piloto de Bot (H5-01). Produce controles como un Jugador: no toca el kart. Sin three ni DOM, determinista
// (usa el RNG de la sim para cambiar de carril).
import { forwardSpeed, NO_INPUT } from './kart';
import type { KartInput } from './kart';
import { kartConfig } from './kartConfig';
import { nextRandom } from './items';
import { sampleAhead } from './track';
import type { SimState } from './loop';

export type BotDifficulty = 'easy' | 'normal' | 'hard';
export const BOT_DIFFICULTIES: BotDifficulty[] = ['easy', 'normal', 'hard'];

interface DifficultyParams {
  speedScale: number; // velocidad tope relativa (92 / 97 / 100 %)
  lineError: number; // m de error lateral aleatorio de la línea (menos = más precisa)
  steerGain: number; // rad -> steer
  driftLevel: number; // nivel de carga al que suelta el Derrape (Mini-turbo)
  cornerSafety: number; // 0..1: cuánto de la velocidad máxima de curva se atreve a usar
}

// Valores ajustables en vivo desde el panel.
export const botConfig = {
  difficulty: 'normal' as BotDifficulty,
  lookAhead: 12, // m base de la línea de mira
  lookAheadSpeed: 0.4, // m extra por m/s
  laneRange: 0.4, // fracción del semiancho de la Pista del carril propio (±)
  laneChangeMin: 3, // s
  laneChangeMax: 7, // s
  laneRate: 1.5, // m/s de desplazamiento entre carriles
  brakeDecel: 15.4, // m/s² con los que planea frenar
  rubberBand: 0.03, // +3 % de velocidad tope si va muy atrás
  rubberGap: 60, // m detrás del líder para activarlo
  driftYawMin: 0.4, // rad/s: deriva si la curva pide más giro que eso (sin derrapar, a crucero el kart gira ~0.35)
  difficulties: {
    easy: { speedScale: 0.92, lineError: 2.2, steerGain: 1.6, driftLevel: 1, cornerSafety: 0.78 },
    normal: { speedScale: 0.97, lineError: 1.0, steerGain: 2.0, driftLevel: 2, cornerSafety: 0.85 },
    hard: { speedScale: 1.0, lineError: 0.3, steerGain: 2.4, driftLevel: 3, cornerSafety: 0.9 },
  } as Record<BotDifficulty, DifficultyParams>,
};
export type BotConfig = typeof botConfig;

const STEP = 1 / 60;
export const BOT_STUCK_SPEED = 2; // m/s
export const BOT_STUCK_TIME = 1.5; // s
export const BOT_REVERSE_TIME = 1; // s
const BOLT_RANGE = 25;
const BOLT_CONE = (10 * Math.PI) / 180;
const OIL_RANGE = 15;
const OIL_MAX_HOLD = 8; // s: si no hay nadie atrás, lo suelta igual
const STRAIGHT_KAPPA = 0.004; // 1/m: por debajo, recta
const FORK_DECIDE = 80; // m antes de una bifurcación en que el Bot elige rama
const FORK_FORGET = 20; // m después de la bifurcación en que olvida la elección

export interface BotState {
  lane: number; // m, desplazamiento lateral actual (+ = izquierda)
  laneTarget: number;
  laneTimer: number; // s hasta el próximo cambio de carril
  stuckTime: number;
  reverseTime: number;
  reverseSteer: number;
  itemHold: number; // s con el mismo Ítem en mano
  take: number; // rama que eligió para la bifurcación que viene (0 = seguir por la principal)
  abort: boolean; // sale de la ruta B (arrancó sin la velocidad del salto)
  bias: number; // m: empuje lateral hacia el interior de la curva que viene (para no rozar el muro exterior)
  decidedFor: number; // rama de la bifurcación ya sorteada en esta aproximación (0 = ninguna)
}

export function createBotState(index: number): BotState {
  return { lane: 0, laneTarget: 0, laneTimer: 0.5 + index * 0.6, stuckTime: 0, reverseTime: 0, reverseSteer: 0, itemHold: 0, take: 0, abort: false, bias: 0, decidedFor: 0 };
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

// Velocidad máxima (m/s) para tomar una curva de curvatura kappa (1/m) con el manejo del kart.
function plainSpeed(kappa: number): number {
  const c = kartConfig;
  return c.steerRate / (kappa + (c.steerRate * (1 - c.steerAtMax)) / c.maxSpeed);
}
function cornerSpeed(kappa: number, safety: number): number {
  const c = kartConfig;
  const vn = plainSpeed(kappa); // sin derrapar
  const vd = (c.driftTurnMax * 0.85) / kappa; // derrapando
  const v = vd >= c.driftMinSpeed + 2 ? Math.max(vn, vd) : vn;
  return v * safety;
}

export function botInput(state: SimState, index: number, cfg: BotConfig): KartInput {
  const bot = state.bots[index];
  if (!bot) return NO_INPUT;
  const kart = state.karts[index];
  const { track, race } = state;
  const dp = cfg.difficulties[cfg.difficulty];
  const racing = race.phase === 'racing' && !race.racers[index].finished;
  const speed = Math.hypot(kart.vx, kart.vz);
  const vf = forwardSpeed(kart);
  const dt = STEP; // la sim corre a paso fijo

  const cur = track.branches[kart.branch] ?? track.branches[0];
  const here = cur.samples[Math.min(kart.trackHint, cur.samples.length - 1)];

  // Bifurcaciones: a unos metros de cada una sortea con botWeight (el RNG de la sim). Los saltos con puerta
  // solo se intentan si el kart ya viaja a la velocidad que piden; los Bots fáciles no toman rutas con riesgo.
  if (racing && kart.branch === 0) {
    for (let b = 1; b < track.branches.length; b++) {
      const r = track.branches[b];
      const toFork = r.from - here.s;
      if (toFork > 0 && toFork < FORK_DECIDE) {
        if (bot.decidedFor !== b) {
          bot.decidedFor = b;
          const risky = r.gateSpeed > 0 || r.botWeight < 0.3;
          const weight = cfg.difficulty === 'easy' && risky ? 0 : r.botWeight;
          const fast = r.gateSpeed === 0 || speed >= r.gateSpeed * 1.08;
          bot.take = nextRandom(state.rng) < weight && fast ? b : 0;
        }
      } else if ((toFork <= -FORK_FORGET || toFork >= FORK_DECIDE) && bot.decidedFor === b) {
        bot.decidedFor = 0;
        bot.take = 0;
      }
    }
  }
    if (kart.branch === 0) bot.abort = false;
  else if (cur.gateSpeed > 0 && here.s < cur.holes[0][0] - 10 && speed < cur.gateSpeed * 1.02 && !kart.airborne && kart.respawnTime <= 0 && racing) bot.abort = true;
  const ahead = (d: number) => sampleAhead(track, kart.branch, kart.trackHint, d, bot.take, bot.abort);

  // En el aire no hay control: espera aterrizar derecho.
  if (kart.airborne) return { throttle: 1, brake: 0, steer: 0, drift: false, item: false };

  // Carril propio: cambia cada tanto (RNG de la sim) y se desplaza suave.
  if (racing) {
    bot.laneTimer -= dt;
    if (bot.laneTimer <= 0) {
      bot.laneTimer = cfg.laneChangeMin + nextRandom(state.rng) * (cfg.laneChangeMax - cfg.laneChangeMin);
      const range = cfg.laneRange * (here.w / 2);
      bot.laneTarget = clamp((nextRandom(state.rng) * 2 - 1) * range + (nextRandom(state.rng) * 2 - 1) * dp.lineError, -range, range);
    }
    // En la rampa de un salto va por el centro: la zona de aterrizaje y el despegue piden entrar derecho.
    if (cur.gateSpeed > 0) bot.laneTarget = 0;
    bot.lane += clamp(bot.laneTarget - bot.lane, -cfg.laneRate * dt, cfg.laneRate * dt);
  }

  // Línea: punto de la Pista `lookAhead` m adelante, sobre el carril.
  const look = cfg.lookAhead + cfg.lookAheadSpeed * speed;
  const tp = ahead(look);
  const lane = bot.lane + bot.bias;
  const tx = tp.x + tp.tz * lane;
  const tz = tp.z - tp.tx * lane;
  const delta = wrap(Math.atan2(tx - kart.x, tz - kart.z) - kart.heading);
  // A mayor velocidad el kart gira menos por unidad de steer: se compensa con más ganancia.
  let steer = clamp(delta * dp.steerGain * (0.5 + speed / 40), -1, 1);

  // Curvatura adelante: velocidad permitida con frenado planeado.
  let kappaNear = 0; // 0-12 m
  let kappaMid = 0; // 12-40 m
  let midSign = 0; // lado de esa curva (+ = izquierda)
  let kappaFar = 0; // 0-90 m (recta para el Mini-turbo)
  let kappaNitro = 0; // 0-130 m (recta para el Nitro)
  let allowed = Infinity;
  const win = 6;
  for (let d = 0; d <= 130; d += 5) {
    const a = ahead(d);
    const b = ahead(d + win);
    const signed = wrap(Math.atan2(b.tx, b.tz) - Math.atan2(a.tx, a.tz)) / win;
    const kappa = Math.abs(signed);
    if (d <= 12) kappaNear = Math.max(kappaNear, kappa);
    if (d > 12 && d <= 40 && kappa > kappaMid) {
      kappaMid = kappa;
      midSign = Math.sign(signed);
    }
    if (d <= 90) kappaFar = Math.max(kappaFar, kappa);
    kappaNitro = Math.max(kappaNitro, kappa);
    if (kappa > 1e-4) {
      const vc = cornerSpeed(kappa, dp.cornerSafety);
      allowed = Math.min(allowed, Math.sqrt(vc * vc + 2 * cfg.brakeDecel * d));
    }
  }

  // En una curva apunta hacia el lado interior (el kart se abre hacia afuera): menos roces con el muro y fuera de la Pista.
  const biasTarget = kappaMid > 0.006 && cur.gateSpeed === 0 ? midSign * Math.min(1, kappaMid * 120) * Math.max(0, Math.min(2.2, here.w / 2 - 3.5)) : 0;
  bot.bias += (biasTarget - bot.bias) * Math.min(1, 2.5 * dt);

  // Tope de velocidad por dificultad (+3 % si va muy atrás).
  const leader = race.racers.reduce((m, r) => Math.max(m, r.progress), -Infinity);
  const cruise = kartConfig.accel / kartConfig.drag;
  let cap = cruise * dp.speedScale;
  if (leader - race.racers[index].progress > cfg.rubberGap) cap *= 1 + cfg.rubberBand;

  const boosting = kart.boostTimeLeft > 0;
  let throttle: 0 | 1 = 1;
  let brake: 0 | 1 = 0;
  if (!boosting && speed > cap) throttle = 0;
  if (speed > allowed * 1.05) {
    throttle = 0;
    brake = 1;
  } else if (speed > allowed) throttle = 0;

  // Derrape: entra en curvas largas que no se toman sin derrapar; suelta al nivel de la dificultad.
  let drift = false;
  if (kart.drifting) {
    // Suelta al terminar la curva, o al nivel de la dificultad si adelante hay recta para el Mini-turbo
    // (con el impulso el kart casi no dobla: soltar con otra curva cerca lo manda a la pared).
    const curveOn = kappaNear > 0.012 || kappaMid > 0.02;
    const over = delta * kart.driftDir < -0.05; // el Derrape ya gira más de lo que pide la línea
    const straight = kappaFar < STRAIGHT_KAPPA * 2;
    drift = curveOn && !over && !(kart.driftLevel >= dp.driftLevel && straight);
  } else if (racing && kart.spinTime <= 0 && !kart.offTrack && speed > kartConfig.driftMinSpeed + 2) {
    const kappa = Math.max(kappaNear, kappaMid);
    if (kappaMid * speed > cfg.driftYawMin && speed > plainSpeed(kappa) * 0.9 && steer * midSign > 0.35) drift = true;
  }
  if (drift && !kart.drifting && Math.abs(steer) < 0.35) steer = steer < 0 ? -0.5 : 0.5;

  // Atascado: marcha atrás 1 s girando al revés.
  if (racing && kart.spinTime <= 0 && kart.respawnTime <= 0) {
    if (bot.reverseTime > 0) {
      bot.reverseTime -= dt;
    } else if (speed < BOT_STUCK_SPEED) {
      bot.stuckTime += dt;
      if (bot.stuckTime >= BOT_STUCK_TIME) {
        bot.stuckTime = 0;
        bot.reverseTime = BOT_REVERSE_TIME;
        bot.reverseSteer = delta >= 0 ? -1 : 1;
      }
    } else {
      bot.stuckTime = 0;
    }
  }
  if (bot.reverseTime > 0 && racing) {
    return { throttle: 0, brake: 1, steer: bot.reverseSteer, drift: false, item: false };
  }

  // Ítems.
  let item = false;
  const ki = state.kartItems[index];
  if (racing && ki.item !== null && ki.roll === 0 && kart.spinTime <= 0) {
    bot.itemHold += dt;
    const fx = Math.sin(kart.heading);
    const fz = Math.cos(kart.heading);
    if (ki.item === 'nitro') {
      const order = [...race.racers].sort((a, b) => b.progress - a.progress);
      const last = order[order.length - 1] === race.racers[index] && race.racers.length > 1;
      item = (kappaNitro < STRAIGHT_KAPPA && !kart.drifting) || last;
    } else if (ki.item === 'bolt') {
      item = state.karts.some((o, j) => {
        if (j === index) return false;
        const dx = o.x - kart.x;
        const dz = o.z - kart.z;
        const dist = Math.hypot(dx, dz);
        return dist < BOLT_RANGE && dist > 1 && dx * fx + dz * fz > 0 && Math.abs(wrap(Math.atan2(dx, dz) - kart.heading)) < BOLT_CONE;
      });
    } else {
      item =
        bot.itemHold > OIL_MAX_HOLD ||
        state.karts.some((o, j) => {
          if (j === index) return false;
          const dx = o.x - kart.x;
          const dz = o.z - kart.z;
          return Math.hypot(dx, dz) < OIL_RANGE && dx * fx + dz * fz < 0;
        });
    }
  } else {
    bot.itemHold = 0;
  }
  if (vf < 0) steer = -steer;
  return { throttle, brake, steer, drift, item };
}
