// Piloto de Bot (H5-01). Produce controles como un Jugador: no toca el kart. Sin three ni DOM, determinista
// (usa el RNG de la sim para cambiar de carril).
import { forwardSpeed, NO_INPUT } from './kart';
import type { KartInput } from './kart';
import { kartConfig } from './kartConfig';
import { nextRandom } from './items';
import { branchSampleAt, sampleAhead } from './track';
import type { Branch, Hazard, Track } from './track';
import { createHazardPose, hazardAt, BELL, TRUCK } from './hazards';
import type { SimState } from './loop';

export type BotDifficulty = 'easy' | 'normal' | 'hard';
export const BOT_DIFFICULTIES: BotDifficulty[] = ['easy', 'normal', 'hard'];

interface DifficultyParams {
  speedScale: number; // velocidad tope relativa (92 / 97 / 100 %)
  lineError: number; // m de error lateral aleatorio de la línea (menos = más precisa)
  steerGain: number; // rad -> steer
  trickSkill: number; // 0..1: cuántas veces acierta el truco de una rampa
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
    easy: { speedScale: 0.92, lineError: 2.2, steerGain: 1.6, trickSkill: 0.25, driftLevel: 1, cornerSafety: 0.78 },
    normal: { speedScale: 0.97, lineError: 1.0, steerGain: 2.0, trickSkill: 0.55, driftLevel: 2, cornerSafety: 0.85 },
    hard: { speedScale: 1.0, lineError: 0.3, steerGain: 2.4, trickSkill: 0.85, driftLevel: 3, cornerSafety: 0.9 },
  } as Record<BotDifficulty, DifficultyParams>,
};
export type BotConfig = typeof botConfig;

const STEP = 1 / 60;
const BOLT_RANGE = 25;
const BOLT_CONE = (10 * Math.PI) / 180;
const OIL_RANGE = 15;
const OIL_MAX_HOLD = 8; // s: si no hay nadie atrás, lo suelta igual
const STRAIGHT_KAPPA = 0.004; // 1/m: por debajo, recta
const FORK_DECIDE = 80; // m antes de una bifurcación en que el Bot elige rama
const GATE_MARGIN = 1.03; // margen sobre la velocidad de la puerta de un salto
const PAD_LOOK_MIN = 6; // m: mira mínima al apuntar a un pad
const PAD_LEAD = 1.5; // m que apunta más allá del pad al venir de la principal: entra corrido hacia ese lado
const RAMP_DECIDE = 75; // m antes de una rampa en que el Bot elige subirla o esquivarla
const RAMP_WEIGHT = 0.9; // probabilidad de subirla cuando el Peligro vecino lo deja
const RAMP_REACH = 5.5; // m que se corre como mucho entre un Peligro y una rampa
const HAZARD_LOOK = 60; // m antes de un Peligro en que lo empieza a esquivar
const HAZARD_BRAKE = 24; // m antes de un Peligro en que levanta el pie si igual lo va a tocar
const DODGE_RATE = 7; // m/s de desplazamiento lateral para una rampa o un Peligro
const FORK_FORGET = 20; // m después de la bifurcación en que olvida la elección

export interface BotState {
  lane: number; // m, desplazamiento lateral actual (+ = izquierda)
  laneTarget: number;
  laneTimer: number; // s hasta el próximo cambio de carril
  itemHold: number; // s con el mismo Ítem en mano
  take: number; // rama que eligió para la bifurcación que viene (0 = seguir por la principal)
  abort: boolean; // sale de la ruta B (no llega al salto con la velocidad de la puerta)
  bias: number; // m: empuje lateral hacia el interior de la curva que viene (para no rozar el muro exterior)
  ramp: number; // rampa que tiene decidida (-1: ninguna)
  rampTake: boolean; // la sube
  trick: boolean; // en esa rampa hace el truco
  decidedFor: number; // rama de la bifurcación ya sorteada en esta aproximación (0 = ninguna)
}

export function createBotState(index: number): BotState {
  return { lane: 0, laneTarget: 0, laneTimer: 0.5 + index * 0.6, itemHold: 0, take: 0, abort: false, bias: 0, ramp: -1, rampTake: false, trick: false, decidedFor: 0 };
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

// Pads de turbo de una rama en coordenadas de esa rama (s del centro, lateral). Una vez por Pista.
interface PadSpot {
  s: number;
  lateral: number;
  half: number; // m, semilargo
  away: number; // lado contrario a la principal, de donde se llega (+ = izquierda)
}
const padCache = new WeakMap<Track, PadSpot[][]>();
function padsOf(track: Track, branch: number): PadSpot[] {
  let all = padCache.get(track);
  if (!all) {
    const main = track.branches[0];
    all = track.branches.map((br, bi) => {
      const fork = main.samples[branchSampleAt(main, br.from)];
      return track.pads
        .filter((p) => p.branch === bi)
        .map((p) => {
          let best = br.samples[0];
          let bd = Infinity;
          for (const sm of br.samples) {
            const d = Math.hypot(sm.x - p.x, sm.z - p.z);
            if (d < bd) {
              bd = d;
              best = sm;
            }
          }
          const lateral = (p.x - best.x) * best.tz - (p.z - best.z) * best.tx;
          return { s: best.s, lateral, half: p.len / 2, away: Math.sign((best.x - fork.x) * fork.tz - (best.z - fork.z) * fork.tx) };
        });
    });
    padCache.set(track, all);
  }
  return all[branch];
}

// Velocidad (m/s) con que llegaría al borde de la rampa acelerando a fondo desde `s0` (s de la ruta; negativo: antes de la
// boca), con el impulso que lleva y el de los pads que le quedan por pisar. Mismo modelo longitudinal que `stepKart`.
const RAMP_STEP = 1; // m
function lipSpeed(track: Track, branch: number, s0: number, speed: number, boostLeft: number, cap: number): number {
  const c = kartConfig;
  const br: Branch = track.branches[branch];
  const pads = padsOf(track, branch);
  const ds = br.length / (br.samples.length - 1);
  const top = c.maxSpeed + c.boostSpeed;
  let v = Math.max(speed, 1);
  let boost = boostLeft;
  for (let s = s0; s < br.holes[0][0]; s += RAMP_STEP) {
    if (pads.some((p) => Math.abs(s - p.s) <= p.half)) boost = Math.max(boost, c.boostTime[Math.min(2, c.padBoost - 1)]);
    const dt = RAMP_STEP / v;
    const slope = s < 0 ? 0 : br.samples[Math.min(br.samples.length - 1, Math.round(s / ds))].slope;
    const pull = (c.gravity * c.slopeFactor * slope) / Math.sqrt(1 + slope * slope);
    v += ((boost > 0 || v < cap ? c.accel : 0) - v * c.drag - pull) * dt;
    if (boost > 0) v = Math.min(top, v + c.boostAccel * dt);
    v = Math.max(v, 1);
    boost = Math.max(0, boost - dt);
  }
  return v;
}

const hz = createHazardPose();
// Carril para pasar lejos de un Peligro que está `d` m adelante, viniendo por el lateral `lat`: si por ahí pasa, sigue
// derecho; si no, el lado libre más cercano (sin zigzaguear). NaN: cuando llegue no va a estorbar a nadie.
function dodgeLane(state: SimState, h: Hazard, d: number, speed: number, half: number, lat: number): number {
  hazardAt(h, state.raceTime + d / Math.max(8, speed), hz);
  const room = h.kind === 'bell' ? BELL.radius + 2.6 : TRUCK.half + 2.6;
  if (!hz.out || Math.abs(hz.lat) > half + room) return NaN;
  const max = half - 1.5;
  if (Math.abs(hz.lat - lat) >= room) return clamp(lat, -max, max);
  const [a, b] = [hz.lat + room, hz.lat - room];
  if (Math.abs(a) > max) return clamp(b, -max, max);
  if (Math.abs(b) > max) return a;
  return Math.abs(a - lat) < Math.abs(b - lat) ? a : b;
}
// Carril para lo que viene en la recta: subir o esquivar una rampa, o pasar lejos de un Peligro. NaN: nada cerca.
function stuntLane(state: SimState, bot: BotState, s: number, speed: number, half: number, skill: number, lat: number): number {
  const { track } = state;
  const gap = (at: number): number => (((at - s) % track.length) + track.length) % track.length;
  let lane = NaN;
  let near = Infinity;
  for (let i = 0; i < track.ramps.length; i++) {
    const r = track.ramps[i];
    const toEnd = gap(r.s1);
    if (toEnd > RAMP_DECIDE) {
      if (bot.ramp === i) bot.ramp = -1;
      continue;
    }
    if (bot.ramp !== i) {
      bot.ramp = i;
      bot.rampTake = nextRandom(state.rng) < RAMP_WEIGHT;
      bot.trick = nextRandom(state.rng) < skill;
      // No la sube si el Peligro de antes o de después lo obliga a cruzarse de lado a lado.
      for (const h of track.hazards) {
        const to = dodgeLane(state, h, gap(h.s), speed, half, r.lateral);
        if (gap(h.s) < toEnd + HAZARD_LOOK && Math.abs(to - r.lateral) > RAMP_REACH) bot.rampTake = false;
      }
    }
    near = toEnd;
    lane = bot.rampTake ? r.lateral : -Math.sign(r.lateral) * half * 0.4;
  }
  for (const h of track.hazards) {
    const d = gap(h.s);
    if (d > HAZARD_LOOK || d > near) continue;
    near = d;
    const to = dodgeLane(state, h, d, speed, half, lat);
    if (!Number.isNaN(to)) lane = to;
  }
  return lane;
}

// ¿Va a tocar un Peligro que tiene cerca, siguiendo por el lateral `lat`?
function hazardAhead(state: SimState, s: number, lat: number, speed: number): boolean {
  const { track, raceTime } = state;
  for (const h of track.hazards) {
    const d = (((h.s - s) % track.length) + track.length) % track.length;
    if (d > HAZARD_BRAKE || d < 2) continue;
    hazardAt(h, raceTime + d / Math.max(8, speed), hz);
    if (hz.out && hz.y < 1.3 && Math.abs(hz.lat - lat) < (h.kind === 'bell' ? BELL.radius : TRUCK.half) + 1) return true;
  }
  return false;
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

  // Tope de velocidad por dificultad.
  const cruise = kartConfig.accel / kartConfig.drag;
  let cap = cruise * dp.speedScale;

  // Bifurcaciones: a unos metros de cada una sortea con botWeight (el RNG de la sim). Los saltos con puerta solo se
  // intentan si al borde de la rampa va a llegar con la velocidad que piden, contando los pads de esa ruta; los Bots
  // fáciles no toman rutas con riesgo.
  if (racing && kart.branch === 0) {
    for (let b = 1; b < track.branches.length; b++) {
      const r = track.branches[b];
      const toFork = r.from - here.s;
      if (bot.take > 0 && bot.take !== b && toFork > 0) continue; // ya eligió una salida: no la cambia por la siguiente
      if (toFork > 0 && toFork < FORK_DECIDE) {
        if (bot.decidedFor !== b) {
          bot.decidedFor = b;
          const risky = r.gateSpeed > 0 || r.botWeight < 0.3;
          const weight = cfg.difficulty === 'easy' && risky ? 0 : r.botWeight;
          const fast = r.gateSpeed === 0 || lipSpeed(track, b, -toFork, speed, kart.boostTimeLeft, cap) >= r.gateSpeed * GATE_MARGIN;
          bot.take = nextRandom(state.rng) < weight && fast ? b : 0;
        }
      } else if ((toFork <= -FORK_FORGET || toFork >= FORK_DECIDE) && bot.decidedFor === b) {
        bot.decidedFor = 0;
        bot.take = 0;
      }
    }
  }
  if (kart.branch === 0) bot.abort = false;
  else if (cur.gateSpeed > 0 && here.s < cur.holes[0][0] - 10 && !kart.airborne && kart.respawnTime <= 0 && racing) {
    // Los pads que ya pasó no cuentan: si no pisó el de la rampa (o alguien lo frenó), abandona.
    if (lipSpeed(track, kart.branch, here.s, speed, kart.boostTimeLeft, cap) < cur.gateSpeed * GATE_MARGIN) bot.abort = true;
  }
  const ahead = (d: number) => sampleAhead(track, kart.branch, kart.trackHint, d, bot.take, bot.abort);

  const lateral = (kart.x - here.x) * here.tz - (kart.z - here.z) * here.tx;
  const stunt = kart.branch === 0 && bot.take === 0 ? stuntLane(state, bot, here.s, speed, here.w / 2, dp.trickSkill, lateral) : NaN;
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
    // Hacia un salto apunta al pad de la rampa y, pasado el pad, al centro: el aterrizaje y el despegue piden ir derecho.
    const jump = cur.gateSpeed > 0 ? kart.branch : bot.take > 0 && track.branches[bot.take].gateSpeed > 0 ? bot.take : 0;
    if (jump > 0) {
      const next = padsOf(track, jump).find((p) => kart.branch !== jump || here.s < p.s + p.half);
      bot.laneTarget = next ? next.lateral + PAD_LEAD * next.away : 0;
    }
    const goal = Number.isNaN(stunt) ? bot.laneTarget : stunt;
    const rate = Number.isNaN(stunt) ? cfg.laneRate : DODGE_RATE;
    bot.lane += clamp(goal - bot.lane, -rate * dt, rate * dt);
  }

  // Línea: punto de la Pista `lookAhead` m adelante, sobre el carril.
  // En la ruta de un salto no mira más allá del pad: si no, la curva de entrada lo hacía pasar por al lado.
  const pad = cur.gateSpeed > 0 && !bot.abort ? padsOf(track, kart.branch).find((p) => here.s < p.s) : undefined;
  const look = Math.min(cfg.lookAhead + cfg.lookAheadSpeed * speed, pad ? Math.max(PAD_LOOK_MIN, pad.s - here.s) : Infinity);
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

  // +3 % de tope si va muy atrás.
  const leader = race.racers.reduce((m, r) => Math.max(m, r.progress), -Infinity);
  if (leader - race.racers[index].progress > cfg.rubberGap) cap *= 1 + cfg.rubberBand;

  const boosting = kart.boostTimeLeft > 0;
  let throttle: 0 | 1 = 1;
  let brake: 0 | 1 = 0;
  if (!boosting && speed > cap) throttle = 0;
  if (speed > allowed * 1.05) {
    throttle = 0;
    brake = 1;
  } else if (speed > allowed) throttle = 0;
  if (racing && kart.branch === 0 && speed > 9) {
    if (hazardAhead(state, here.s, lateral, speed)) {
      throttle = 0;
      brake = 1;
    }
  }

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

  // Truco: Derrape justo antes del borde de la rampa.
  const q = kart.branch === 0 ? track.ramps.findIndex((r) => here.s >= r.s0 && here.s <= r.s1) : -1;
  if (q >= 0) drift = bot.trick && bot.ramp === q && !kart.drifting && track.ramps[q].s1 - here.s < speed * kartConfig.trickEarly * 0.7;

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
