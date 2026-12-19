// Parámetros de manejo del kart (m, s, rad). Objeto mutable: el panel de ajuste lo edita en vivo.
export interface KartConfig {
  maxSpeed: number;
  accel: number;
  brake: number;
  reverseMax: number;
  drag: number;
  steerRate: number;
  steerAtMax: number;
  grip: number;
  offTrackMaxSpeed: number;
  wallBounce: number;
  kartBounce: number; // 0..1: rebote entre karts (componente normal de la velocidad relativa)
  // Feel (H1-04).
  steerResponse: number; // 1/s: el giro real crece hacia el pedido
  steerRelease: number; // 1/s: el giro real se suelta
  steerInputRate: number; // 1/s: suavizado de la dirección del teclado
  wallAlign: number; // 0..1 por choque: cuánto gira el rumbo hacia la tangente de la pared
  wallSpeedLoss: number; // 0..1: fracción de velocidad perdida en un choque de frente
  offTrackDecel: number; // m/s²: frenada hacia offTrackMaxSpeed fuera de la Pista
  // Derrape y Mini-turbo (H1-03).
  driftMinSpeed: number; // m/s para entrar y sostener el Derrape
  driftMinSpeedOffTrack: number; // m/s, ídem fuera de la Pista
  driftTurnMax: number; // rad/s girando hacia adentro
  driftTurnMin: number; // rad/s girando hacia afuera
  driftVisualAngle: number; // rad que se abre la orientación visual
  driftGrip: number;
  driftDrag: number; // 1/s, arrastre extra mientras se derrapa // agarre lateral durante el Derrape
  driftLevels: [number, number, number]; // s de carga para los niveles 1..3
  boostSpeed: number; // m/s sobre maxSpeed durante el Mini-turbo
  boostTime: [number, number, number]; // s de Mini-turbo según el nivel
  boostAccel: number; // m/s² para alcanzar la velocidad del Mini-turbo
}

// Manejo base, ajustado por el usuario en H1-02. Cada vehículo futuro tendrá su propio
// KartConfig derivado de esta base (stepKart ya recibe la config por parámetro).
export const defaultKartConfig: Readonly<KartConfig> = {
  maxSpeed: 48.5,
  accel: 16,
  brake: 30,
  reverseMax: 8,
  drag: 0.4,
  steerRate: 2,
  steerAtMax: 0.06,
  grip: 8,
  offTrackMaxSpeed: 12,
  wallBounce: 0.3,
  kartBounce: 0.3,
  steerResponse: 8,
  steerRelease: 10,
  steerInputRate: 10,
  wallAlign: 0.5,
  wallSpeedLoss: 0.5,
  offTrackDecel: 7,
  // Valores ajustados por el usuario jugando (H1-03). Ojo: con drag lineal, la velocidad de crucero ronda accel/drag = 40 m/s,
  // por debajo de maxSpeed.
  driftMinSpeed: 16.5,
  driftMinSpeedOffTrack: 8, // debajo de offTrackMaxSpeed (12)
  driftTurnMax: 1.6,
  driftTurnMin: 0.6,
  driftVisualAngle: 0.26,
  driftGrip: 5, // spec: 3 (deslizamiento de ~46° a giro máximo); 5 da ~27°
  driftLevels: [0.7, 1.4, 2.1],
  driftDrag: 0.2, // el crucero en Derrape baja de ~40 a ~27 m/s
  boostSpeed: 8,
  boostTime: [0.5, 0.9, 1.3],
  boostAccel: 60,
};

// Copia con arreglos propios: el panel edita kartConfig sin tocar la base.
export function cloneKartConfig(c: Readonly<KartConfig>): KartConfig {
  return { ...c, driftLevels: [...c.driftLevels], boostTime: [...c.boostTime] };
}

export const kartConfig: KartConfig = cloneKartConfig(defaultKartConfig);
