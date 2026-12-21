// Qué hace el kart, en términos de sonido: marcha, carga del motor, contacto y eventos sueltos. Puro: sin Web Audio.
// Lee solo KartFrame, así que funciona igual con la sim local que con los snapshots de un Invitado.
import type { KartFrame } from '../render/scene';
import { kartConfig } from '../sim/kartConfig';
import type { AudioConfig } from './audio-config';

export type DriveInput = Pick<
  KartFrame,
  'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'speed' | 'accelLong' | 'drifting' | 'driftLevel' | 'boosting' | 'nitro' | 'impact' | 'offTrack' | 'airborne' | 'respawning' | 'spinning'
>;

// Valor de cada evento. level: nivel 1..3 · boost: nivel del Derrape que lo dio (0 = pad o aterrizaje) ·
// scrape y hit: m/s contra el obstáculo · land: m/s de caída · nitro y spin: 0.
export type DriveEvent = 'level' | 'boost' | 'nitro' | 'scrape' | 'hit' | 'land' | 'spin';

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const smoothstep = (a: number, b: number, x: number): number => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};

// ---- marchas -----------------------------------------------------------------------------------------------

const LAST_GEAR = 3;
const gearTop = (c: AudioConfig, gear: number): number => (gear === 0 ? c.gear1 : gear === 1 ? c.gear2 : gear === 2 ? c.gear3 : c.gear4);

// Marcha (0..3) para esa velocidad, viniendo de `gear`. Baja más abajo de donde sube: no oscila en el límite.
export function stepGear(gear: number, speed: number, c: AudioConfig): number {
  let g = gear;
  while (g < LAST_GEAR && speed > gearTop(c, g)) g++;
  while (g > 0 && speed < gearTop(c, g - 1) * (1 - c.gearHysteresis)) g--;
  return g;
}

// Giro del motor: 0 = ralentí, 1 = tope de la marcha (con turbo pasa de 1).
export function gearRpm(gear: number, speed: number, c: AudioConfig): number {
  const lo = gear === 0 ? 0 : gearTop(c, gear - 1);
  const base = gear === 0 ? 0 : c.gearDrop;
  return Math.max(0, base + ((1 - base) * (speed - lo)) / Math.max(1, gearTop(c, gear) - lo));
}

// ---- seguimiento de un kart --------------------------------------------------------------------------------

const QUIET = 0.25; // s sin eventos después de un salto de posición o de reaparecer
const PEAK_WAIT = 0.06; // s que se espera el pico de `impact` (a un Invitado le sube en varios frames)
const HIT_MEMORY = 0.25; // s: un choque tapa los más flojos que siguen
const CONTACT_HOLD = 0.25; // s sin `impact` para dar por terminado el contacto
const CONTACT_FADE = 0.12; // s sin `impact` para que se corte el raspón (el roce sostenido lo renueva cada ~0,1 s)
const SPEED_LAG = 0.08; // s: velocidad «de antes del choque»
const SPEED_SLACK = 3; // m/s de cambio que explican el giro y el motor, sin choque
const LAND_QUIET = 0.2; // s en que `impact` es el del aterrizaje
const LAND_WAIT = 0.07; // s como mucho entre que toca el piso y suena
const BOOST_FADE = 12; // m/s²: lo que la sim frena por encima de la velocidad máxima al terminar un turbo
const RPM_LAG = 0.6; // s: contra este promedio se mira si el giro del motor está quieto
const RPM_STEADY = 0.05; // diferencia con el promedio hasta la que cuenta como quieto
const CRUISE_OUT = 0.2; // s que tarda el motor en volver al frente al soltar o derrapar
const CRUISE_DRIFT = 0.8; // s, si solo cambió la velocidad
const MIN_AIR = 0.12; // s en el aire para que cuente

export interface KartTracker {
  readonly gear: number; // 0..3
  readonly rpm: number; // ver gearRpm
  readonly load: number; // 0..1: cuánto empuja el motor (deducido: KartFrame no trae el acelerador)
  readonly cruise: number; // 0..1: hace rato que el motor va parejo
  readonly contact: number; // 0..1: rozando algo
  update(f: DriveInput, dt: number, c: AudioConfig, emit: (kind: DriveEvent, value: number) => void): void;
  reset(): void; // el próximo frame solo toma nota, sin eventos
}

export function createKartTracker(): KartTracker {
  let fresh = true;
  let quiet = 0;
  let gear = 0;
  let rpm = 0;
  let load = 0;
  let rpmLag = 0;
  let cruise = 0;
  let contact = 0;
  const prev = { x: 0, y: 0, z: 0, speed: 0, level: 0, boosting: false, nitro: false, spinning: false, impact: 0 };
  // Aire.
  let airTime = 0;
  let airVy = 0;
  let landWait = -1;
  let landQuiet = 0;
  // Choques.
  let lagX = 0; // velocidad con retraso
  let lagZ = 0;
  let peak = 0; // pico en espera (0 = ninguno)
  let peakAge = 0;
  let recent = 0; // fuerza del último choque, que se va olvidando
  let sinceContact = 1;
  let firedInContact = false;

  const settle = (f: DriveInput): void => {
    fresh = false;
    quiet = QUIET;
    airTime = 0;
    airVy = 0;
    landWait = -1;
    landQuiet = 0;
    lagX = f.vx;
    lagZ = f.vz;
    peak = 0;
    recent = 0;
    sinceContact = 1;
    firedInContact = false;
    contact = 0;
  };

  function motor(f: DriveInput, v: number, dt: number, c: AudioConfig): void {
    gear = stepGear(gear, v, c);
    rpm = gearRpm(gear, v, c);
    // La fuerza sale de sumarle el arrastre a la aceleración: en crucero va a fondo con accelLong = 0.
    const drag = kartConfig.drag + (f.drifting ? kartConfig.driftDrag : 0);
    // Por encima del tope (fin de un turbo, o fuera de la Pista) la sim frena aunque se acelere: eso no es soltar.
    const fade = f.offTrack ? (v > kartConfig.offTrackMaxSpeed + 0.05 ? kartConfig.offTrackDecel : 0) : v > kartConfig.maxSpeed + 0.05 ? BOOST_FADE : 0;
    const push = (f.accelLong + drag * v + fade) / Math.max(0.1, kartConfig.accel);
    const want = f.respawning || f.spinning ? 0 : f.airborne ? 0.75 : f.boosting ? 1 : smoothstep(0.2, 0.75, push);
    load += (want - load) * (1 - Math.exp(-dt / (want > load ? 0.08 : 0.2)));
    rpmLag += (rpm - rpmLag) * (1 - Math.exp(-dt / RPM_LAG));
    const working = v < c.gear1 || want < 0.6 || f.drifting; // acá el motor cuenta algo: al frente
    const steady = !working && Math.abs(rpm - rpmLag) < RPM_STEADY;
    if (working || !f.boosting) cruise += ((steady ? 1 : 0) - cruise) * (1 - Math.exp(-dt / (working ? CRUISE_OUT : steady ? Math.max(0.05, c.cruiseTime) : CRUISE_DRIFT)));
  }

  function landing(f: DriveInput, dt: number, c: AudioConfig, live: boolean, emit: (kind: DriveEvent, value: number) => void): void {
    landQuiet = Math.max(0, landQuiet - dt);
    if (f.airborne && !f.respawning) {
      airTime += dt;
      airVy = f.vy; // la caída es la última velocidad vertical en el aire
    } else {
      if (airTime >= MIN_AIR && -airVy >= c.landMin) {
        landWait = LAND_WAIT;
        landQuiet = LAND_QUIET;
      }
      airTime = 0;
    }
    if (landWait < 0) return;
    // A un Invitado `airborne` se le apaga hasta un snapshot antes: suena cuando la caída se frena.
    landWait -= dt;
    if (landWait >= 0 && f.vy < airVy * 0.3) return;
    landWait = -1;
    if (live) emit('land', -airVy);
  }

  // `impact` salta y decae. Se espera a que deje de subir y suena una sola vez; mientras siga el contacto los roces no
  // vuelven a sonar (para eso está `contact`) y solo cuenta otro golpe si es de los fuertes.
  function impacts(f: DriveInput, dt: number, c: AudioConfig, live: boolean, emit: (kind: DriveEvent, value: number) => void): void {
    sinceContact += dt;
    if (sinceContact > CONTACT_HOLD) firedInContact = false;
    if (f.impact > 0.05 && landQuiet === 0 && live) sinceContact = 0;
    contact += ((sinceContact < CONTACT_FADE ? 1 : 0) - contact) * (1 - Math.exp(-dt / 0.04));
    recent *= Math.exp(-dt / HIT_MEMORY);
    if (peak > 0) {
      peakAge += dt;
      if (f.impact >= peak && peakAge < PEAK_WAIT) {
        peak = f.impact;
        return;
      }
      // A un Invitado el pico le llega gastado, según en qué snapshot cae: el cambio de velocidad dice cuánto fue.
      const strength = Math.max(peak, f.impact, Math.hypot(f.vx - lagX, f.vz - lagZ) - SPEED_SLACK);
      emit(strength < c.scrapeMax ? 'scrape' : 'hit', strength);
      recent = strength;
      firedInContact = true;
      peak = 0;
      return;
    }
    const floor = Math.max(c.hitMin, recent * 1.2, firedInContact ? c.scrapeMax : 0, landQuiet > 0 ? -airVy * 0.5 + 6 : 0);
    if (live && f.impact > floor && f.impact > prev.impact + 0.3) {
      peak = f.impact;
      peakAge = 0;
      return;
    }
    const a = 1 - Math.exp(-dt / SPEED_LAG);
    lagX += (f.vx - lagX) * a;
    lagZ += (f.vz - lagZ) * a;
  }

  return {
    get gear() {
      return gear;
    },
    get rpm() {
      return rpm;
    },
    get load() {
      return load;
    },
    get cruise() {
      return cruise;
    },
    get contact() {
      return contact;
    },
    reset(): void {
      fresh = true;
    },
    update(f, dt, c, emit): void {
      const v = Math.abs(f.speed);
      const moved = Math.hypot(f.x - prev.x, f.y - prev.y, f.z - prev.z);
      const jump = moved > 3 + (2.5 * Math.max(v, prev.speed) + Math.abs(f.vy)) * dt;
      if (fresh || f.respawning || jump) settle(f);
      quiet = Math.max(0, quiet - dt);
      const live = quiet === 0;

      motor(f, v, dt, c);
      if (live) {
        if (f.driftLevel > prev.level) emit('level', f.driftLevel);
        // Soltar un Derrape cargado durante otro turbo también es un Mini-turbo; perderlo contra un muro, no.
        const released = prev.level > 0 && f.driftLevel === 0 && f.impact < c.hitMin;
        if (f.boosting && f.nitro && !prev.nitro) emit('nitro', 0);
        else if (f.boosting && !f.nitro && (!prev.boosting || released)) emit('boost', prev.level);
        if (f.spinning && !prev.spinning) emit('spin', 0);
      }
      landing(f, dt, c, live, emit);
      impacts(f, dt, c, live, emit);

      prev.x = f.x;
      prev.y = f.y;
      prev.z = f.z;
      prev.speed = v;
      prev.level = f.driftLevel;
      prev.boosting = f.boosting;
      prev.nitro = f.nitro;
      prev.spinning = f.spinning;
      prev.impact = f.impact;
    },
  };
}
