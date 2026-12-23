// Manejo arcade del kart. Puro: sin three ni DOM, determinista, solo dt.
import type { Track, TrackQuery, TrackSample } from './track';
import { flowAt, kartWallMargin, nearestWall, onOtherRoad, queryTrack, KART_HALF_W, START_INDEX } from './track';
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
  // Rampas con truco (R-01). Por la red viaja solo `trick`.
  trick: number; // pirueta en curso: s que faltan, con el signo del lado (+ = izquierda); 0 = ninguna
  trickDone: boolean; // truco logrado en este salto: turbo al caer
  rampJump: boolean; // el salto en curso salió del borde de una rampa
  trickPress: number; // s desde que apretó Derrape (tope TRICK_IDLE)
  driftHeld: boolean; // Derrape apretado en el paso anterior
  // Choques y encauzado (H1-05). No viajan por la red.
  wallTurn: number; // s restantes de la salida de un choque: rumbo y velocidad van hacia wallHeading (0 = manejo normal)
  wallHeading: number; // rad: rumbo de salida, a lo largo del obstáculo y en el sentido de la Pista
  wallSpeed: number; // m/s de salida
  wallTouch: number; // s desde los que se considera que sigue rozando: el Derrape no carga
  wrongTime: number; // s acelerando en contramano
  autoTurn: 0 | 1 | -1; // giro automático hacia adelante en curso (+ = izquierda)
  stuckTime: number; // s acelerando sin avanzar
  held: number; // m/s que traía cuando lo atajó un Peligro: los recupera cuando le deja paso (ver hazards)
}

export const NO_INPUT: KartInput = { throttle: 0, brake: 0, steer: 0, drift: false, item: false };

const FULL_STEER_SPEED = 4; // m/s a partir de los que el giro es completo
const IMPACT_DECAY = 35; // 1/s: el impact llega a ~0 en 0.2 s
const PUSH_BACK_MAX = 5.6; // m/s: lo más rápido que un golpe de otro kart lo lleva hacia atrás
const PUSH_BACK_DECEL = 11.2; // m/s²: frenada de ese retroceso (no hay marcha atrás)
const WALL_NOSE_MIN = 0.03; // la trompa apunta al muro más que esto (seno): el choque endereza el rumbo
const WALL_TURN_HOLD = 1.3; // la salida dura esto × wallTurnTime desde el último contacto
const WALL_REHIT = 4; // m/s contra el obstáculo que cuentan como otro choque mientras dura la salida del anterior
const WALL_DEFLECT_MAX = (35 * Math.PI) / 180; // desvío máximo del rumbo de salida respecto de la Pista (postes y puntas de isla)
const BLUNT = 0.6; // tangente que avanza menos que esto (coseno): el obstáculo se choca de frente
const BLUNT_SLIP = 0.7; // fracción de la velocidad de salida con que se escurre de costado
const WALL_TOUCH_TIME = 0.1; // s
const WRONG_WAY_COS = Math.cos((95 * Math.PI) / 180); // más de 95° del sentido de la Pista
const WRONG_WAY_STEER = 0.3; // |steer| con el que el volante elige el lado del giro
const WRONG_WAY_DONE = 0.3; // rad que faltan al devolver el control
const WRONG_WAY_EASE = 6; // 1/s: el giro se afloja al llegar
const STUCK_SPEED = 2; // m/s
const STUCK_EXIT_SPEED = 6; // m/s con que se despega del obstáculo
const STUCK_REACH = 0.6; // m: obstáculos de los que se separa al destrabarse
const DRIFT_STEER_MIN = 0.3; // |steer| mínimo para entrar al Derrape
const DRIFT_SLIDE_RATE = 10; // 1/s, suavizado de la apertura visual
const BOOST_FADE = 12; // m/s² de caída suave al terminar el Mini-turbo
const TAKEOFF_EPS = 0.3; // m: cuánto tiene que caer el suelo bajo la trayectoria para despegar
const MAX_GROUND_STEP = 0.8; // m por paso: más que eso es un escalón, no una pendiente
const LAND_TOL = 0.8; // m: por debajo del borde de una plataforma que todavía se sube a ella
const RESPAWN_RUNUP = 1.15; // × velocidad de la puerta
const TRICK_IDLE = 0.5; // s: apretar otra vez antes de esto no cuenta (no sirve machacar el botón)
const RAMP_CURB = 0.35; // m: el costado de una rampa más alto que esto se choca
const BOWL_SLIP = 0.45; // 0..1: cuánta gravedad lo baja de las orillas de un cauce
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
    trick: 0,
    trickDone: false,
    rampJump: false,
    trickPress: TRICK_IDLE,
    driftHeld: false,
    wallTurn: 0,
    wallHeading: 0,
    wallSpeed: 0,
    wallTouch: 0,
    wrongTime: 0,
    autoTurn: 0,
    stuckTime: 0,
    held: 0,
  };
}

function startTrick(k: KartState, steer: number, cfg: KartConfig): void {
  k.trickDone = true;
  k.trick = (steer < 0 ? -1 : 1) * cfg.trickTime;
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

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

// Suelta los controles automáticos (salida de un choque, giro hacia adelante y destrabado).
function clearAssist(k: KartState): void {
  k.wallTurn = 0;
  k.wallTouch = 0;
  k.wrongTime = 0;
  k.autoTurn = 0;
  k.stuckTime = 0;
  k.held = 0;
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
  clearAssist(k);
  endDrift(k);
  k.respawnTime = cfg.respawnTime;
  k.respawnSpeed = br.gateSpeed * RESPAWN_RUNUP; // en una ruta con salto, sale ya a la velocidad de la puerta
}

// Respuesta a un obstáculo: (nx, nz) = normal unitaria que apunta hacia él; `sm` = muestra de la Pista en ese punto.
// `side` (islas): lado de la Pista por el que se la esquiva si se la choca de frente (+ = izquierda, 0 = el más cercano).
// La velocidad sale a lo largo del obstáculo y siempre en el sentido de la Pista; el rumbo la sigue en `wallTurnTime`.
function wallHit(k: KartState, cfg: KartConfig, nx: number, nz: number, sm: TrackSample, side: number, drift: boolean, dt: number): void {
  const vn = k.vx * nx + k.vz * nz;
  if (vn <= 0) return;
  const spinning = k.spinTime > 0;
  const air = k.airborne;
  const ahead = nx * sm.tz - nz * sm.tx; // cuánto avanza por la Pista la tangente (-nz, nx)
  const left = -nz * sm.tz - nx * sm.tx; // y cuánto va hacia la izquierda
  const forward = (side !== 0 && Math.abs(ahead) < BLUNT ? left * side : ahead) >= 0 ? 1 : -1;
  const tx = -nz * forward;
  const tz = nx * forward;
  const spd = Math.hypot(k.vx, k.vz);
  const vt = k.vx * tx + k.vz * tz;
  k.impact = Math.max(k.impact, vn);
  k.wallTouch = WALL_TOUCH_TIME;
  // Pérdida ∝ 1 - cos(ángulo con la salida): rozando casi nada, de frente wallSpeedLoss, en contramano hasta el doble.
  const keep = Math.max(0, 1 - cfg.wallSpeedLoss * (1 - vt / Math.max(spd, 0.001)));
  const out = Math.max(0, spd * keep - cfg.wallScrape * dt); // y el roce sostenido frena
  // Rebote: la componente contra el obstáculo se invierte, chica.
  k.vx -= nx * vn * (1 + cfg.wallBounce);
  k.vz -= nz * vn * (1 + cfg.wallBounce);
  const fx = Math.sin(k.heading);
  const fz = Math.cos(k.heading);
  const along = fx * tx + fz * tz;
  const busy = k.wallTurn > 0;
  if (spinning || (!busy && along > 0 && fx * nx + fz * nz < WALL_NOSE_MIN)) {
    // En Trompo, o con la trompa ya hacia afuera: resbala con el rumbo que lleva.
    const add = (spinning ? vt * keep : out) - vt;
    k.vx += tx * add;
    k.vz += tz * add;
    return;
  }
  if (k.drifting) {
    endDrift(k); // sin Mini-turbo: apoyarse en el muro no sostiene un Derrape
    k.driftLocked = drift;
  }
  const track = Math.atan2(sm.tx, sm.tz);
  k.wallHeading = track + Math.max(-WALL_DEFLECT_MAX, Math.min(WALL_DEFLECT_MAX, wrap(Math.atan2(tx, tz) - track)));
  k.wallSpeed = !busy ? out : vn > WALL_REHIT ? Math.min(k.wallSpeed, out) : Math.max(0, k.wallSpeed - cfg.wallScrape * dt);
  if (Math.abs(ahead) < BLUNT && !air) {
    // Poste o punta de isla de frente: se escurre de costado enseguida, sin quedar apretado contra él.
    const add = Math.max(0, k.wallSpeed * BLUNT_SLIP - vt);
    k.vx += tx * add;
    k.vz += tz * add;
  }
  k.wallTurn = cfg.wallTurnTime * WALL_TURN_HOLD;
  k.autoTurn = 0;
  k.wrongTime = 0;
}

// Separadores (islas) de los empalmes y postes que toca el kart con `reach` m de más: cápsulas iguales a lo visible.
// `hit(ux, uz, depth)`: normal que apunta al kart y m que se mete.
function touchGores(k: KartState, track: Track, reach: number, hit: (ux: number, uz: number, depth: number, post: boolean) => void): void {
  for (const gore of track.gores) {
    const pts = gore.pts;
    for (let i = 0; i + 1 < pts.length || (pts.length === 1 && i === 0); i++) {
      const a = pts[i];
      const b = pts[Math.min(i + 1, pts.length - 1)];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const l2 = ex * ex + ez * ez;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((k.x - a.x) * ex + (k.z - a.z) * ez) / l2)) : 0;
      const dx = k.x - (a.x + ex * t);
      const dz = k.z - (a.z + ez * t);
      const d = Math.hypot(dx, dz);
      const hw = a.hw + (b.hw - a.hw) * t;
      // En la punta de una isla el radio crece con su semiancho (sin colisión invisible sobre el asfalto); el poste es entero.
      const need = hw + reach + (gore.kind === 'post' ? KART_HALF_W : KART_HALF_W * Math.min(1, hw / 0.8));
      if (d >= need || Math.abs(a.y + (b.y - a.y) * t - k.y) > 2) continue;
      hit(d > 1e-6 ? dx / d : 1, d > 1e-6 ? dz / d : 0, need - d, gore.kind === 'post');
    }
  }
}

// Trabado: sale despacio hacia adelante y alejándose de los obstáculos que tiene pegados.
function unstick(k: KartState, track: Track, q: TrackQuery, cfg: KartConfig): void {
  const sm = track.branches[q.branch].samples[q.index];
  let ax = 0;
  let az = 0;
  if (Math.abs(q.lateral) > q.w / 2 + kartWallMargin(track) - STUCK_REACH && !onOtherRoad(track, q, k.x, k.z)) {
    const side = q.lateral > 0 ? 1 : -1;
    ax -= sm.tz * side;
    az += sm.tx * side;
  }
  touchGores(k, track, STUCK_REACH, (ux, uz) => {
    ax += ux;
    az += uz;
  });
  let lat = Math.max(-1, Math.min(1, ax * sm.tz - az * sm.tx)); // + = hacia la izquierda
  if (Math.abs(lat) < 0.3 && (ax !== 0 || az !== 0)) lat = -Math.sign(q.lateral); // encajado: hacia el centro
  k.wallHeading = Math.atan2(sm.tx, sm.tz) + lat * WALL_DEFLECT_MAX;
  k.wallSpeed = STUCK_EXIT_SPEED;
  k.wallTurn = cfg.wallTurnTime * WALL_TURN_HOLD;
  k.autoTurn = 0;
  k.wrongTime = 0;
  k.stuckTime = 0;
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
    clearAssist(k);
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
  const pressed = input.drift && !k.driftHeld && k.trickPress >= TRICK_IDLE;
  k.driftHeld = input.drift;
  k.trickPress = pressed ? 0 : Math.min(TRICK_IDLE, k.trickPress + dt);
  if (k.trick !== 0) k.trick = Math.sign(k.trick) * Math.max(0, Math.abs(k.trick) - dt);
  if (spinning) k.trick = 0;
  if (air && k.rampJump && !k.trickDone && pressed && k.airTime <= cfg.trickLate) startTrick(k, input.steer, cfg);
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
  k.wallTouch = Math.max(0, k.wallTouch - dt);

  const trackDir = track.branches[q0.branch].samples[q0.index];
  const gas = input.throttle === 1 && input.brake === 0 && !air && !spinning;
  // Trabado: acelera y no avanza (karts atravesados, un hueco entre obstáculos).
  k.stuckTime = gas && Math.hypot(k.vx, k.vz) < STUCK_SPEED ? k.stuckTime + dt : 0;
  if (k.stuckTime >= cfg.stuckTime) unstick(k, track, q0, cfg);
  // Contramano: acelera mirando para atrás; el giro va por el lado más corto o por el que pide el volante.
  if (!gas || k.drifting || k.wallTurn > 0) {
    k.wrongTime = 0;
    k.autoTurn = 0;
  } else if (k.autoTurn === 0) {
    k.wrongTime = fx * trackDir.tx + fz * trackDir.tz < WRONG_WAY_COS ? k.wrongTime + dt : 0;
    if (k.wrongTime >= cfg.wrongWayDelay) {
      const short = wrap(Math.atan2(trackDir.tx, trackDir.tz) - k.heading);
      k.autoTurn = (Math.abs(input.steer) > WRONG_WAY_STEER ? input.steer : short) >= 0 ? 1 : -1;
      k.wrongTime = 0;
    }
  }
  if (spinning) k.wallTurn = 0;

  if (k.wallTurn > 0) {
    // Salida de un choque: el rumbo va a wallHeading con un resorte crítico (sin salto) y la velocidad lo acompaña.
    k.wallTurn = Math.max(0, k.wallTurn - dt);
    k.driftLocked = k.driftLocked && input.drift;
    k.driftSlide += (0 - k.driftSlide) * (1 - Math.exp(-DRIFT_SLIDE_RATE * dt));
    if (k.boostTimeLeft > 0) k.boostTimeLeft = Math.max(0, k.boostTimeLeft - dt);
    if (k.boostTimeLeft === 0) k.boostExtra = 0;
    const w = 4 / cfg.wallTurnTime; // 1/s: a wallTurnTime falta < 10 % del giro
    // El volante desvía apenas la salida, sin pelearla. Solución exacta del resorte: estable con cualquier dt.
    const aim = k.wallHeading + (2 * k.steerSmooth * cfg.steerRate * cfg.steerAtMax) / w;
    const err = wrap(aim - k.heading);
    const b = w * err - k.yawRate;
    const decay = Math.exp(-w * dt);
    const next = (err + b * dt) * decay;
    k.yawRate = w * next - b * decay;
    k.heading += err - next;
    let acc = 0;
    if (!air) {
      acc = (input.throttle ? cfg.accel : 0) - (input.brake ? cfg.brake : 0) - k.wallSpeed * cfg.drag;
      const cap = offTrack ? Math.min(cfg.maxSpeed, cfg.offTrackMaxSpeed) : k.boostTimeLeft > 0 ? Infinity : cfg.maxSpeed;
      const v0 = k.wallSpeed;
      k.wallSpeed = Math.max(0, v0 + acc * dt);
      if (k.wallSpeed > cap) k.wallSpeed = Math.max(cap, k.wallSpeed - (offTrack ? cfg.offTrackDecel : BOOST_FADE) * dt);
      acc = dt > 0 ? (k.wallSpeed - v0) / dt : 0;
    }
    const ease = 1 - decay;
    k.vx += (Math.sin(k.wallHeading) * k.wallSpeed - k.vx) * ease;
    k.vz += (Math.cos(k.wallHeading) * k.wallSpeed - k.vz) * ease;
    k.x += k.vx * dt;
    k.z += k.vz * dt;
    k.accelLong = acc;
    if (k.wallTouch === 0 && Math.abs(next) < WALL_NOSE_MIN && Math.abs(k.yawRate) < 0.5) k.wallTurn = 0;
  } else if (air) {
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
    } else if (!k.driftLocked && Math.abs(input.steer) > DRIFT_STEER_MIN && vf > 0 && speed > driftMin && q0.ramp < 0) {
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
      if (k.wallTouch === 0) k.driftCharge += dt * (inward >= 0 ? 1 + 0.5 * inward : 1 + 0.4 * inward);
      let lvl = 0;
      for (let i = 0; i < cfg.driftLevels.length; i++) if (k.driftCharge >= cfg.driftLevels[i]) lvl = i + 1;
      k.driftLevel = lvl;
    } else if (k.autoTurn !== 0) {
      const left = wrap(Math.atan2(trackDir.tx, trackDir.tz) - k.heading) * k.autoTurn;
      const rest = left < -WRONG_WAY_DONE ? left + 2 * Math.PI : left; // por el lado elegido, aunque sea el largo
      if (rest < WRONG_WAY_DONE) k.autoTurn = 0;
      else yawTarget = k.autoTurn * Math.min(cfg.wrongWayRate, rest * WRONG_WAY_EASE);
    } else {
      // Giro: escala con la velocidad; si un golpe lo lleva hacia atrás se invierte.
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
    if (input.brake && vf > 0) vf = Math.max(0, vf - cfg.brake * dt); // el freno solo frena
    if (vf < 0) vf = Math.min(0, vf + PUSH_BACK_DECEL * dt);
    // En Derrape el piso frena un poco más (driftDrag se suma al arrastre).
    vf -= vf * (cfg.drag + (k.drifting ? cfg.driftDrag : 0) + (spinning ? itemConfig.spinDrag : 0)) * dt;
    // Pendiente: la gravedad a lo largo del rumbo, atenuada por slopeFactor.
    const sf = q0.gx * fx + q0.gz * fz;
    const pull = ((cfg.gravity * cfg.slopeFactor * sf) / Math.sqrt(1 + sf * sf)) * dt;
    // Sin marcha atrás: la subida lo detiene pero no lo hace retroceder; con el freno puesto tampoco se va cuesta abajo.
    if (vf > pull && !(input.brake && vf === 0)) vf -= pull;
    else if (vf > 0) vf = 0;

    // Mini-turbo: empuja hacia maxSpeed + boostSpeed; al acabar, vuelve suave a maxSpeed.
    const boosting = k.boostTimeLeft > 0 && !offTrack;
    if (k.boostTimeLeft > 0) k.boostTimeLeft = Math.max(0, k.boostTimeLeft - dt);
    if (k.boostTimeLeft === 0) k.boostExtra = 0;
    const boostTarget = cfg.maxSpeed + Math.max(cfg.boostSpeed, k.boostExtra);
    if (boosting && vf < boostTarget) vf = Math.min(boostTarget, vf + cfg.boostAccel * dt);

    const cap = offTrack ? Math.min(cfg.maxSpeed, cfg.offTrackMaxSpeed) : boosting ? boostTarget : cfg.maxSpeed;
    if (vf > cap) vf = Math.max(cap, vf - (offTrack ? cfg.offTrackDecel : BOOST_FADE) * dt);
    if (vf < -PUSH_BACK_MAX) vf = -PUSH_BACK_MAX;

    k.vx = fx * vf + fz * vl;
    k.vz = fz * vf - fx * vl;
    k.x += k.vx * dt;
    k.z += k.vz * dt;
    const side = track.branches[q0.branch].samples[q0.index];
    if (side.bowl) {
      // En el cauce la gravedad lo baja hacia el medio: a las orillas se sube con impulso.
      const tilt = q0.gx * side.tz - q0.gz * side.tx;
      const slip = (cfg.gravity * BOWL_SLIP * tilt) / (1 + tilt * tilt);
      k.x -= side.tz * slip * dt;
      k.z += side.tx * slip * dt;
    }
    if (q0.branch === 0 && track.flows.length) {
      // La corriente lo lleva como una cinta: suma a su propia velocidad.
      const push = flowAt(track, q0.s, q0.lateral) * dt;
      k.x += side.tx * push;
      k.z += side.tz * push;
    }
    k.accelLong = dt > 0 ? (vf - vf0) / dt : 0;
  }

  // Pared invisible: el borde del kart (no su centro) toca la cara interior del muro visible.
  let q = queryTrack(track, k.x, k.z, q0.index, q0.branch, k.y);
  let pushed = false;
  k.trackHint = q.index;
  k.branch = q.branch;
  const limit = q.w / 2 + kartWallMargin(track);
  if (Math.abs(q.lateral) > limit && !onOtherRoad(track, q, k.x, k.z)) {
    pushed = true;
    const { sm, side, depth } = nearestWall(track, q, k.x, k.z);
    const nx = sm.tz * side; // hacia el muro
    const nz = -sm.tx * side;
    k.x -= nx * depth;
    k.z -= nz * depth;
    wallHit(k, cfg, nx, nz, sm, 0, input.drift, dt);
  }
  touchGores(k, track, 0, (ux, uz, depth, post) => {
    k.x += ux * depth;
    k.z += uz * depth;
    pushed = true;
    // Una isla se esquiva por el lado en que está el kart; si ahí no hay calzada, hacia el centro de su rama.
    const sm = track.branches[q.branch].samples[q.index];
    const side = post ? 0 : onOtherRoad(track, q, k.x, k.z) ? Math.sign(ux * sm.tz - uz * sm.tx) : -Math.sign(q.lateral);
    wallHit(k, cfg, -ux, -uz, sm, side, input.drift, dt);
  });
  // Costado de una rampa: más alto que un cordón, se choca como un muro.
  for (let i = 0; q.branch === 0 && i < track.ramps.length; i++) {
    const r = track.ramps[i];
    if (q.ramp === i && q0.ramp === i) continue; // ya venía arriba
    const reach = r.w / 2 + KART_HALF_W;
    const off = q.lateral - r.lateral;
    if (q.s < r.s0 || q.s > r.s1 || Math.abs(off) >= reach) continue;
    const top = (r.h * (q.s - r.s0)) / (r.s1 - r.s0);
    const floor = q.ramp === i ? q.y - top : q.y;
    if (top < RAMP_CURB || k.y > floor + top - RAMP_CURB) continue;
    const sm = track.samples[q.index];
    const side = off >= 0 ? 1 : -1;
    const depth = (reach - Math.abs(off)) * side;
    pushed = true;
    if (r.s1 - q.s < Math.abs(depth)) {
      // Contra el frente a pique (en contramano): sale hacia adelante, por donde vino.
      k.x += sm.tx * (r.s1 - q.s + 0.05);
      k.z += sm.tz * (r.s1 - q.s + 0.05);
      wallHit(k, cfg, -sm.tx, -sm.tz, sm, side, input.drift, dt);
      continue;
    }
    k.x += sm.tz * depth;
    k.z -= sm.tx * depth;
    wallHit(k, cfg, -sm.tz * side, sm.tx * side, sm, 0, input.drift, dt);
  }
  if (pushed) {
    // Tras empujar contra una isla, vuelve a limitar contra el muro del borde.
    q = queryTrack(track, k.x, k.z, q.index, q.branch, k.y);
    const lim2 = q.w / 2 + kartWallMargin(track);
    if (Math.abs(q.lateral) > lim2 && !onOtherRoad(track, q, k.x, k.z)) {
      const w = nearestWall(track, q, k.x, k.z);
      k.x -= w.sm.tz * w.side * w.depth;
      k.z += w.sm.tx * w.side * w.depth;
      q = queryTrack(track, k.x, k.z, q.index, q.branch, k.y);
    }
  } // el suelo bajo la posición ya corregida

  // Vertical: pegado al suelo, despegue (el suelo cae más rápido que la gravedad, o no hay suelo) y aterrizaje.
  const g = cfg.gravity;
  if (!k.airborne) {
    const yb = k.y + k.vy * dt - 0.5 * g * dt * dt; // trayectoria balística desde la velocidad vertical del suelo
    // Contra el muro el suelo se corrige a mano: ahí solo cuenta un escalón de verdad.
    if (q.hole || (q.y < yb - (pushed ? MAX_GROUND_STEP : TAKEOFF_EPS) && q.branch === q0.branch)) {
      k.airborne = true;
      k.airTime = 0;
      k.rampJump = q0.ramp >= 0 && q.ramp < 0 && q.s > track.ramps[q0.ramp].s1; // por el borde, no por el costado
      k.trickDone = false;
      if (k.rampJump && k.trickPress <= cfg.trickEarly) startTrick(k, input.steer, cfg);
      k.y = yb;
      k.vy -= g * dt;
      if (k.drifting) {
        endDrift(k);
        k.driftLocked = input.drift;
      }
      if (q0.branch === 0 && track.flows.length) {
        // Sale volando con el envión del agua.
        const push = flowAt(track, q0.s, q0.lateral);
        k.vx += trackDir.tx * push;
        k.vz += trackDir.tz * push;
      }
    } else {
      // Velocidad vertical del suelo bajo el kart: por diferencia, salvo con un escalón (cambio de rama, costado de una
      // rampa) o contra la pared (el suelo se corrige a mano), donde se estima con el gradiente.
      const dy = q.y - k.y;
      k.vy = !pushed && q.branch === q0.branch && q.ramp === q0.ramp && Math.abs(dy) <= MAX_GROUND_STEP ? dy / dt : q.gx * k.vx + q.gz * k.vz;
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
      if (k.rampJump || k.airTime >= cfg.landBoostMinAir) {
        const sm = track.branches[q.branch].samples[q.index];
        const along = Math.sin(k.heading) * sm.tx + Math.cos(k.heading) * sm.tz;
        if (k.spinTime > 0) {
          // En Trompo no hay premio ni castigo por caer.
        } else if (along >= MIN_CLEAN_COS) {
          // De una rampa, el turbo hay que ganárselo con el truco.
          const level = k.rampJump ? (k.trickDone ? cfg.trickBoost : 0) : cfg.landBoost;
          if (level > 0) k.boostTimeLeft = Math.max(k.boostTimeLeft, cfg.boostTime[Math.min(2, level - 1)]);
        } else if (k.airTime >= cfg.landBoostMinAir) {
          k.vx *= MISALIGNED_KEEP;
          k.vz *= MISALIGNED_KEEP;
        }
      }
      k.rampJump = k.trickDone = false;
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
