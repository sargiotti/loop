// Peso visual del kart (solo render): resortes amortiguados para roll, pitch y rebote vertical.
// El resultado se aplica a un grupo padre del modelo; no toca el modelo en sí.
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
}

export interface MotionOutput {
  roll: number; // rad, sobre el eje Z del grupo (modelo mira a -Z)
  pitch: number; // rad, sobre el eje X (+ = nariz arriba)
  bounce: number; // m, desplazamiento vertical
}

const MAX_STEP = 1 / 120;

export function createKartMotion() {
  const roll = { x: 0, v: 0 };
  const pitch = { x: 0, v: 0 };
  const bounce = { x: 0, v: 0 };
  let t = 0;
  const out: MotionOutput = { roll: 0, pitch: 0, bounce: 0 };

  function spring(s: { x: number; v: number }, target: number, dt: number): void {
    const c = motionConfig;
    s.v += (c.stiffness * (target - s.x) - c.damping * s.v) * dt;
    s.x += s.v * dt;
  }

  return {
    update(m: MotionInput, dtSeconds: number): MotionOutput {
      const c = motionConfig;
      const rad = Math.PI / 180;
      const lat = m.speed * m.yawRate; // m/s², + = curva a la izquierda
      const latN = Math.max(-1, Math.min(1, lat / c.latAccelRef));
      // Se inclina hacia afuera de la curva (curva a la izquierda: lado derecho abajo = z negativo).
      const rollTarget = -latN * c.rollMaxDeg * rad * (m.drifting ? c.driftRollBoost : 1);
      let longN = Math.max(-1, Math.min(1, m.accelLong / c.longAccelRef));
      if (m.boosting) longN = Math.max(longN, 0.7);
      const pitchTarget = longN * c.pitchMaxDeg * rad;

      let left = Math.min(dtSeconds, 0.05);
      while (left > 1e-6) {
        const h = Math.min(MAX_STEP, left);
        left -= h;
        t += h;
        const jitter = m.offTrack ? c.offTrackJitter * Math.min(1, Math.abs(m.speed) / 10) * (Math.sin(t * 61) * 0.6 + Math.sin(t * 37 + 1) * 0.4) : 0;
        spring(roll, rollTarget, h);
        spring(pitch, pitchTarget, h);
        spring(bounce, -Math.min(c.bounceMax, m.impact * c.bounceGain) + jitter, h);
      }
      out.roll = roll.x;
      out.pitch = pitch.x;
      out.bounce = bounce.x;
      return out;
    },
  };
}
