// Valores del audio de manejo (S-01). El panel de ajuste los edita en vivo; un volumen en 0 apaga ese sonido.
export const audioConfig = {
  // Volumen de cada capa.
  engine: 0.21,
  road: 0.2,
  wind: 0.2, // a tope en una recta larga: sube de a poco y sopla en cada ráfaga
  gravel: 0.24, // fuera de la Pista
  squeal: 0.16, // chirrido del Derrape
  chime: 0.26, // aviso de nivel del Derrape
  turbo: 0.42, // Mini-turbo
  nitro: 0.6,
  scrape: 0.3, // roce contra un muro u otro kart
  hit: 0.95, // choque
  wallHit: 0.2, // golpes contra un muro, respecto de los golpes entre karts
  land: 0.75, // aterrizaje
  spin: 0.3, // Trompo
  rivals: 0.75, // los otros karts, respecto de lo mismo en el propio
  // Carrera (S-02).
  music: 0.36, // la música entera
  duck: 0.45, // 0..1: cuánto baja al sonar un aviso
  bpm: 156,
  lastLapBpm: 166,
  cues: 0.55, // semáforo, Ítems, vueltas
  cuesRival: 0.6, // los de otros karts, respecto de los propios
  ambience: 0.04,
  farBell: 0.5, // campana lejana, respecto del ambiente
  echo: 0.5, // eco de la cripta
  // Motor.
  idleHz: 48, // explosiones por segundo en ralentí
  topHz: 172, // y a tope de cada marcha
  gear1: 8, // m/s en los que termina cada marcha
  gear2: 15,
  gear3: 22.5,
  gear4: 36,
  gearDrop: 0.66, // 0..1: giro al entrar en una marcha nueva (1 = sin caída)
  gearHysteresis: 0.16, // baja de marcha a esta fracción por debajo de donde subió
  offLoad: 0.5, // volumen del motor al soltar, respecto de acelerando
  airPitch: 1.08,
  boostPitch: 1.05,
  nitroPitch: 1.1,
  // A velocidad sostenida el motor pasa a segundo plano: si no, es la misma nota toda la Carrera.
  cruiseSoft: 0.8, // 0..1: cuánto se afloja
  cruiseTime: 1, // s que tarda
  strain: 1, // cuánto lo mueven las curvas y las pendientes
  // Golpes (m/s contra el obstáculo).
  hitMin: 1.5, // por debajo no es un choque
  scrapeMax: 6, // hasta acá suena a raspón
  hitFull: 24, // golpe completo
  landMin: 2.5, // m/s de caída
  landFull: 13,
  // Otros karts.
  rivalRange: 60, // m a los que ya no se oyen
  doppler: 0.5, // 1 = real
};
export type AudioConfig = typeof audioConfig;
export const defaultAudioConfig: Readonly<AudioConfig> = Object.freeze({ ...audioConfig });
