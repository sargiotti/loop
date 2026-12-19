// Simulación de paso fijo (60 Hz). Sin imports de three ni del DOM.
import type { Track } from './track';
import { createKart, NO_INPUT, stepKart } from './kart';
import type { KartInput, KartState } from './kart';
import { kartConfig } from './kartConfig';
import { createRace, gridPose, gridSlot, isRaceOver, startRace, stepRace } from './race';
import type { Race } from './race';
import { queryTrack } from './track';

export const STEP_SECONDS = 1 / 60;
const STOP_SPEED = 0.05; // m/s: por debajo, el kart terminado queda quieto

export interface SimState {
  track: Track;
  kart: KartState;
  prevKart: KartState; // estado del paso anterior, para interpolar al renderizar
  input: KartInput;
  race: Race; // Corredores de la Carrera; racers[0] es el Kart
  raceTime: number; // s de Carrera (se detiene al terminar)
}

// Kart en la parrilla (una fila, centrado), con la Carrera lista para la cuenta regresiva.
export function createSimState(track: Track): SimState {
  const { back, lateral } = gridSlot(0, 1);
  const pose = gridPose(track, back, lateral);
  const kart: KartState = { ...createKart(track), x: pose.x, z: pose.z, heading: pose.heading, trackHint: pose.trackHint };
  const race = createRace(1);
  startRace(race, [queryTrack(track, kart.x, kart.z, kart.trackHint).s], track.length);
  return { track, kart, prevKart: { ...kart }, input: { ...NO_INPUT }, race, raceTime: 0 };
}

// Carrera nueva desde la parrilla, en el mismo estado (sin recargar).
export function restartSim(state: SimState): void {
  Object.assign(state, createSimState(state.track));
}

export function stepSim(state: SimState, dt: number): void {
  Object.assign(state.prevKart, state.kart);
  const { kart, track, race } = state;
  if (race.phase === 'countdown') {
    // El kart no se mueve ni corre el reloj; el input se ignora.
    race.countdownLeft -= dt;
    if (race.countdownLeft <= 0) {
      race.countdownLeft = 0;
      race.phase = 'racing';
    }
  } else if (race.phase === 'racing') {
    stepKart(kart, state.input, track, kartConfig, dt);
    state.raceTime += dt;
  } else {
    // Terminado: el input se ignora y el kart frena solo.
    stepKart(kart, NO_INPUT, track, kartConfig, dt);
    if (Math.hypot(kart.vx, kart.vz) < STOP_SPEED) {
      kart.vx = 0;
      kart.vz = 0;
    }
  }
  const s = queryTrack(track, kart.x, kart.z, kart.trackHint).s;
  stepRace(race, [s], state.raceTime, track);
  if (race.phase === 'racing' && isRaceOver(race)) race.phase = 'finished';
}

// Acumulador: el render llama a advance(ms) con el tiempo del frame y
// la simulación avanza en pasos fijos de STEP_SECONDS.
export function createFixedStepLoop(step: (dt: number) => void) {
  let acc = 0;
  return {
    advance(frameMs: number): void {
      acc += Math.min(frameMs, 250) / 1000;
      while (acc >= STEP_SECONDS) {
        step(STEP_SECONDS);
        acc -= STEP_SECONDS;
      }
    },
    // Fracción [0,1) del paso siguiente ya transcurrida.
    alpha(): number {
      return acc / STEP_SECONDS;
    },
  };
}
