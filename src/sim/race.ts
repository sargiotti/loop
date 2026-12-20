// Vueltas, tiempos y posiciones de los Corredores. Puro: sin three ni DOM, determinista (solo dt).
import type { Track } from './track';

export const raceConfig = {
  laps: 3,
  checkpoints: 4,
  countdown: 3, // s de cuenta regresiva antes de largar
  gridBack: 8, // m detrás de la línea de la primera fila
  gridRowGap: 6, // m entre filas de la parrilla
  gridSide: 3, // m a cada lado del centro
  finishTimeout: 30, // s tras llegar el primero: la Carrera termina aunque falten Corredores
}; // mutable, como kartConfig

export type RacePhase = 'countdown' | 'racing' | 'finished';

export interface Racer {
  lap: number; // vuelta en curso, 1-based (queda en `laps` al terminar)
  nextCheckpoint: number; // 1..checkpoints; `checkpoints` = línea de largada
  lapStartTime: number; // s de Carrera al empezar la vuelta en curso
  lapTimes: number[]; // s de cada vuelta completada
  finished: boolean;
  finishTime: number; // s de Carrera al cruzar la última línea
  progress: number; // m: vueltas completas × length + s relativo a la línea (sirve para ordenar)
  prevS: number; // s del paso anterior, para detectar cruces
  behindLine: boolean; // true tras retroceder sobre la línea: queda detrás de ella hasta volver a cruzarla
}

export interface Race {
  racers: Racer[];
  phase: RacePhase;
  countdownLeft: number; // s de cuenta regresiva restantes (en 'countdown')
}

export function createRacer(): Racer {
  return {
    lap: 1,
    nextCheckpoint: 1,
    lapStartTime: 0,
    lapTimes: [],
    finished: false,
    finishTime: 0,
    progress: 0,
    prevS: 0,
    behindLine: false,
  };
}

export function createRace(count: number): Race {
  const racers: Racer[] = [];
  for (let i = 0; i < count; i++) racers.push(createRacer());
  return { racers, phase: 'countdown', countdownLeft: raceConfig.countdown };
}

// Posición de un Corredor en la parrilla: filas de a 2, detrás de la línea.
// Con un solo Corredor va centrado. `back` en m antes de la línea, `lateral` + = izquierda.
export function gridSlot(index: number, count: number, track?: Track): { back: number; lateral: number } {
  const row = Math.floor(index / 2);
  const g = track?.grid;
  if (g) {
    // Pista con parrilla propia: filas de 2, la segunda posición de cada fila un poco más atrás.
    return { back: g.firstRow + row * g.spacing + (index % 2) * g.stagger, lateral: count === 1 ? 0 : g.lateral[index % 2] };
  }
  const back = raceConfig.gridBack + row * raceConfig.gridRowGap;
  const lateral = count === 1 ? 0 : (index % 2 === 0 ? -1 : 1) * raceConfig.gridSide;
  return { back, lateral };
}

// Pose en la Pista de una posición de parrilla (sobre la muestra más cercana, con desplazamiento exacto).
export function gridPose(track: Track, back: number, lateral: number): { x: number; y: number; z: number; heading: number; trackHint: number } {
  const target = track.length - back;
  let best = 0;
  for (let i = 1; i < track.samples.length; i++) {
    if (Math.abs(track.samples[i].s - target) < Math.abs(track.samples[best].s - target)) best = i;
  }
  const sm = track.samples[best];
  const d = target - sm.s;
  return {
    x: sm.x + d * sm.tx + lateral * sm.tz, // izquierda = (tz, -tx)
    z: sm.z + d * sm.tz - lateral * sm.tx,
    y: sm.y,
    heading: Math.atan2(sm.tx, sm.tz),
    trackHint: best,
  };
}

// Fija el punto de partida de cada Corredor (detrás de la línea: progress negativo, sin vuelta contada).
export function startRace(race: Race, s: number[], length: number): void {
  race.racers.forEach((r, i) => {
    r.prevS = s[i];
    r.behindLine = true;
    r.progress = s[i] - length;
  });
}

export function isRaceOver(race: Race): boolean {
  return race.racers.every((r) => r.finished);
}

// Avanza un Corredor con su nueva posición `s` (en m, [0, length)) y el tiempo de Carrera `raceTime`.
// La Pista se parte en `checkpoints` sectores; cada entrada hacia adelante al sector siguiente
// pasa un checkpoint. Saltar un sector no cuenta, y retroceder no cuenta ni resta.
// `starts` (opcional): s de inicio de cada sector, desde 0; sin él, `raceConfig.checkpoints` sectores iguales.
export function advanceRacer(r: Racer, s: number, raceTime: number, length: number, starts: number[] = []): void {
  const prevS = r.prevS;
  r.prevS = s;
  if (r.finished) return;

  // Desplazamiento mínimo sobre la Pista (cruzar la línea: s salta de length a 0).
  let d = s - prevS;
  if (d > length / 2) d -= length;
  if (d < -length / 2) d += length;

  const cps = starts.length > 0 ? starts.length : raceConfig.checkpoints;
  const sector = length / cps;
  const sectorOf = (x: number): number => {
    if (starts.length === 0) return Math.min(cps - 1, Math.floor(x / sector));
    let k = 0;
    while (k + 1 < cps && x >= starts[k + 1]) k++;
    return k;
  };
  const from = sectorOf(prevS);
  const to = sectorOf(s);

  // Solo una entrada hacia adelante al sector siguiente (el sector 0 empieza en la línea).
  if (d > 0 && to === (from + 1) % cps) {
    if (to === 0) {
      // Cruce de la línea: cierra la vuelta solo si pasó todos los checkpoints.
      r.behindLine = false;
      if (r.nextCheckpoint === cps) {
        r.lapTimes.push(raceTime - r.lapStartTime);
        r.lapStartTime = raceTime;
        r.nextCheckpoint = 1;
        if (r.lapTimes.length >= raceConfig.laps) {
          r.finished = true;
          r.finishTime = raceTime;
          r.lap = raceConfig.laps;
        } else {
          r.lap = r.lapTimes.length + 1;
        }
      }
    } else if (to === r.nextCheckpoint) {
      r.nextCheckpoint += 1;
    }
  }

  // Retroceder de la línea (sector 0 → último sector) la deja detrás: progress negativo.
  if (d < 0 && from === 0 && to === cps - 1) r.behindLine = true;
  const lapS = r.behindLine ? s - length : s;
  r.progress = r.lapTimes.length * length + lapS;
}

// Orden de Carrera: terminados primero (por finishTime), después por progress descendente.
export function computePositions(racers: Racer[]): Racer[] {
  return [...racers].sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished) return a.finishTime - b.finishTime;
    return b.progress - a.progress;
  });
}

export function stepRace(race: Race, s: number[], raceTime: number, track: Track): void {
  race.racers.forEach((r, i) => advanceRacer(r, s[i], raceTime, track.length, track.checkpoints));
}
