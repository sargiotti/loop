// Peso visual del kart (solo render): resortes amortiguados para roll, pitch y rebote del chasis, golpe de aterrizaje y
// suspensión de cada rueda. El chasis se mueve sobre las ruedas; la inclinación del suelo va aparte, al kart entero.
export const motionConfig = {
  rollMaxDeg: 6, // ° máximos de roll
  pitchMaxDeg: 4, // ° máximos de pitch
  stiffness: 120, // rigidez del resorte (1/s²)
  damping: 12, // amortiguación (1/s)
  latAccelRef: 25, // m/s² laterales que dan el roll máximo
  longAccelRef: 14, // m/s² longitudinales que dan el pitch máximo
  driftRollBoost: 1.4, // multiplicador de roll en Derrape
  bounceGain: 0.012, // m de hundimiento por m/s de impact
  bounceMax: 0.15, // m
  offTrackJitter: 0.012, // m de temblor fuera de la Pista
  wheelTravel: 0.06, // m de recorrido de cada rueda, hacia arriba y hacia abajo
  wheelStiffness: 900, // 1/s², resorte con el que la rueda baja a buscar el suelo
  wheelDamping: 42, // 1/s
  landMinImpact: 1.5, // m/s de impact al aterrizar: por debajo no se nota
  landFullImpact: 7, // m/s de impact con el golpe completo (el salto del rosetón)
  landSag: 0.06, // m de hundimiento del chasis con el golpe completo
  landSquash: 0.08, // aplaste en Y con el golpe completo (0,08 = 8 %)
  landStiffness: 324, // 1/s²: con landDamping 18 vuelve en ~0,25 s, con un solo rebote
  landDamping: 18, // 1/s
  shadowOpacity: 0.92, // sombra de contacto con el kart en el piso
  shadowSpread: 0.25, // cuánto se agranda por m de altura
  shadowFade: 0.6, // cuánto se aclara por m de altura
};
export const defaultMotionConfig = Object.freeze({ ...motionConfig });

export interface MotionInput {
  speed: number; // m/s hacia adelante (con signo)
  yawRate: number; // rad/s (+ = izquierda)
  accelLong: number; // m/s²
  impact: number; // m/s
  offTrack: boolean;
  drifting: boolean;
  boosting: boolean;
  airborne: boolean;
  respawning: boolean;
  vy: number; // m/s, velocidad vertical
}

export interface MotionOutput {
  roll: number; // rad, sobre el eje Z del grupo (modelo mira a -Z)
  pitch: number; // rad, sobre el eje X (+ = nariz arriba)
  bounce: number; // m, desplazamiento vertical del chasis
  squash: number; // escala en Y del chasis (1 = normal)
  wheels: number[]; // m de cada rueda (fl, fr, rl, rr) respecto del plano del kart
  land: number; // impact (m/s) en el frame en que aterriza; 0 en el resto
}

const MAX_STEP = 1 / 120;
const LAND_WAIT = 0.12; // s máximos hasta que la altura dibujada llega al piso (el Invitado interpola)
const LAND_QUIET = 0.2; // s en que `impact` es el del aterrizaje: no suma otro hundimiento

interface Spring {
  x: number;
  v: number;
}
function spring(s: Spring, target: number, k: number, c: number, dt: number): void {
  s.v += (k * (target - s.x) - c * s.v) * dt;
  s.x += s.v * dt;
}
// Velocidad inicial con la que un resorte en reposo llega a un pico de 1.
function kickForPeak(k: number, c: number): number {
  const w = Math.sqrt(k);
  const z = Math.min(0.99, c / (2 * w));
  return w * Math.exp((z * Math.acos(z)) / Math.sqrt(1 - z * z));
}

export function createKartMotion() {
  const roll: Spring = { x: 0, v: 0 };
  const pitch: Spring = { x: 0, v: 0 };
  const bounce: Spring = { x: 0, v: 0 };
  const land: Spring = { x: 0, v: 0 };
  const wheels: Spring[] = [0, 1, 2, 3].map(() => ({ x: 0, v: 0 }));
  let t = 0;
  let wasAir = false;
  let airVy = 0;
  let pending = 0; // impact del aterrizaje en espera
  let wait = 0;
  let quiet = 0;
  const out: MotionOutput = { roll: 0, pitch: 0, bounce: 0, squash: 1, wheels: [0, 0, 0, 0], land: 0 };

  return {
    // `gap`: m entre el kart y el piso; `ground[i]`: altura del piso bajo la rueda i respecto del plano del kart.
    update(m: MotionInput, dtSeconds: number, gap: number, ground: ArrayLike<number>): MotionOutput {
      const c = motionConfig;
      const rad = Math.PI / 180;

      // Aterrizaje: de `airborne` a falso. El golpe sale de la última velocidad de caída, con la misma cuenta que `impact`
      // en la sim: `impact` decae en ~0,1 s y al Invitado le llega (o no) según en qué snapshot cae.
      out.land = 0;
      if (m.respawning) {
        pending = 0;
      } else if (wasAir && !m.airborne) {
        pending = Math.max(0, Math.min(20, -airVy)) * 0.5;
        wait = LAND_WAIT;
        quiet = LAND_QUIET;
      }
      wasAir = m.airborne && !m.respawning;
      if (wasAir) airVy = m.vy;
      if (pending > 0) {
        wait -= dtSeconds;
        if (gap < 0.08 || wait <= 0) {
          out.land = pending;
          pending = 0;
          const strength = Math.max(0, Math.min(1, (out.land - c.landMinImpact) / Math.max(0.1, c.landFullImpact - c.landMinImpact)));
          land.v += strength * kickForPeak(c.landStiffness, c.landDamping);
        }
      }
      quiet -= dtSeconds;

      const lat = m.speed * m.yawRate; // m/s², + = curva a la izquierda
      const latN = Math.max(-1, Math.min(1, lat / c.latAccelRef));
      // Se inclina hacia afuera de la curva (curva a la izquierda: lado derecho abajo = z negativo).
      const rollTarget = -latN * c.rollMaxDeg * rad * (m.drifting ? c.driftRollBoost : 1);
      let longN = Math.max(-1, Math.min(1, m.accelLong / c.longAccelRef));
      if (m.boosting) longN = Math.max(longN, 0.7);
      const pitchTarget = longN * c.pitchMaxDeg * rad;
      const sink = quiet > 0 ? 0 : Math.min(c.bounceMax, m.impact * c.bounceGain);

      let left = Math.min(dtSeconds, 0.05);
      while (left > 1e-6) {
        const h = Math.min(MAX_STEP, left);
        left -= h;
        t += h;
        const jitter = m.offTrack ? c.offTrackJitter * Math.min(1, Math.abs(m.speed) / 10) * (Math.sin(t * 61) * 0.6 + Math.sin(t * 37 + 1) * 0.4) : 0;
        spring(roll, rollTarget, c.stiffness, c.damping, h);
        spring(pitch, pitchTarget, c.stiffness, c.damping, h);
        spring(bounce, -sink + jitter, c.stiffness, c.damping, h);
        spring(land, 0, c.landStiffness, c.landDamping, h);
        for (let i = 0; i < 4; i++) spring(wheels[i], Math.max(-c.wheelTravel, Math.min(c.wheelTravel, ground[i])), c.wheelStiffness, c.wheelDamping, h);
      }
      for (let i = 0; i < 4; i++) {
        // El suelo empuja la rueda sin atraso; solo la bajada va con resorte.
        const w = wheels[i];
        const floor = Math.min(c.wheelTravel, ground[i]);
        if (w.x < floor) {
          w.x = floor;
          w.v = 0;
        }
        w.x = Math.max(-c.wheelTravel, w.x);
        out.wheels[i] = w.x;
      }
      out.roll = roll.x;
      out.pitch = pitch.x;
      out.bounce = bounce.x - land.x * c.landSag;
      out.squash = 1 - land.x * c.landSquash;
      return out;
    },
  };
}
