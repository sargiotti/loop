// Parámetros de manejo del kart (m, s, rad). Objeto mutable: el panel de ajuste lo edita en vivo.
export interface KartConfig {
  maxSpeed: number;
  accel: number;
  brake: number;
  drag: number;
  steerRate: number;
  steerAtMax: number;
  grip: number;
  offTrackMaxSpeed: number;
  wallBounce: number; // 0..1: fracción de la velocidad contra el obstáculo con que rebota
  kartBounce: number; // 0..1: rebote entre karts (componente normal de la velocidad relativa)
  kartHitSoft: number; // m/s de choque entre karts hasta los que es un toque: casi no frena
  kartHitHard: number; // m/s desde los que frena de lleno
  kartHitLoss: number; // 0..1: fracción de la frenada que queda en un toque
  // Feel (H1-04).
  steerResponse: number; // 1/s: el giro real crece hacia el pedido
  steerRelease: number; // 1/s: el giro real se suelta
  steerInputRate: number; // 1/s: suavizado de la dirección del teclado
  // Choques y encauzado (H1-05).
  wallTurnTime: number; // s que tarda el rumbo en quedar a lo largo del obstáculo
  wallSpeedLoss: number; // 0..1: fracción de velocidad perdida en un choque de frente
  wallScrape: number; // m/s²: frenada mientras roza el obstáculo
  wrongWayDelay: number; // s acelerando en contramano antes de girar solo
  wrongWayRate: number; // rad/s de ese giro
  stuckTime: number; // s acelerando sin avanzar antes de destrabarse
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
  // Pistas 3D (B-02a).
  gravity: number; // m/s²: caída en el aire
  slopeFactor: number; // 0..1: cuánta de la gravedad de la pendiente se aplica a lo largo (chica, para no romper maxSpeed)
  bankGrip: number; // agarre extra por m de sin(peralte) al doblar hacia el lado bajo del peralte
  airSteer: number; // 0..1: fracción del giro que se conserva en el aire
  landBoost: number; // nivel de Mini-turbo (1..3) por un aterrizaje limpio; 0 = ninguno
  landBoostMinAir: number; // s mínimos en el aire para que el aterrizaje cuente
  padBoost: number; // nivel de Mini-turbo de un pad de turbo (1..3)
  respawnTime: number; // s de penalización al caer al foso
  // Truco en las rampas (R-01): Derrape justo al despegar.
  trickEarly: number; // s antes del borde en que ya vale
  trickLate: number; // s después del borde en que todavía vale
  trickTime: number; // s que dura la pirueta (solo visual)
  trickBoost: number; // nivel de Mini-turbo al caer con el truco hecho (1..3)
}

// Manejo base, ajustado por el usuario en H1-02. Cada vehículo futuro tendrá su propio
// KartConfig derivado de esta base (stepKart ya recibe la config por parámetro).
export const defaultKartConfig: Readonly<KartConfig> = {
  maxSpeed: 34, // ×0.7 (era 48.5): crucero accel/drag = 28 m/s
  accel: 11.2, // era 16
  brake: 21, // era 30
  drag: 0.4,
  steerRate: 1.4, // era 2: mismos radios de giro a 0.7× la velocidad
  steerAtMax: 0.3, // era 0.06: a tope casi no doblaba (radio ~400 m); ahora ~80 m
  grip: 8,
  offTrackMaxSpeed: 25, // ~90 % del crucero (28 m/s); era 22: el usuario sentía que la banquina frenaba mucho
  wallBounce: 0.1, // era 0.3
  kartBounce: 0.3,
  kartHitSoft: 9, // ~32 km/h de diferencia
  kartHitHard: 22, // ~80 km/h: contra uno casi parado
  kartHitLoss: 0.15,
  steerResponse: 8,
  steerRelease: 10,
  steerInputRate: 10,
  wallTurnTime: 0.25,
  wallSpeedLoss: 0.42,
  wallScrape: 5,
  wrongWayDelay: 0.3,
  wrongWayRate: 7,
  stuckTime: 0.7,
  offTrackDecel: 3, // frenada suave; era 4.9
  // Valores ajustados por el usuario jugando (H1-03). Ojo: con drag lineal, la velocidad de crucero ronda accel/drag = 40 m/s,
  // por debajo de maxSpeed.
  driftMinSpeed: 11.5, // era 16.5
  driftMinSpeedOffTrack: 5.6, // era 8; debajo de offTrackMaxSpeed
  driftTurnMax: 1.12, // era 1.6
  driftTurnMin: 0.42, // era 0.6
  driftVisualAngle: 0.26,
  driftGrip: 5, // spec: 3 (deslizamiento de ~46° a giro máximo); 5 da ~27°
  driftLevels: [0.7, 1.4, 2.1],
  driftDrag: 0.2, // el crucero en Derrape baja de ~40 a ~27 m/s
  boostSpeed: 5.6, // era 8
  boostTime: [0.5, 0.9, 1.3],
  boostAccel: 42, // era 60
  gravity: 20,
  slopeFactor: 0.35,
  bankGrip: 0.8,
  airSteer: 0.25,
  landBoost: 1,
  landBoostMinAir: 0.4,
  padBoost: 2,
  respawnTime: 3,
  trickEarly: 0.2,
  trickLate: 0.3, // holgado: a un Invitado el despegue le llega un poco tarde
  trickTime: 0.5,
  trickBoost: 2,
};

// Copia con arreglos propios: el panel edita kartConfig sin tocar la base.
export function cloneKartConfig(c: Readonly<KartConfig>): KartConfig {
  return { ...c, driftLevels: [...c.driftLevels], boostTime: [...c.boostTime] };
}

export const kartConfig: KartConfig = cloneKartConfig(defaultKartConfig);
