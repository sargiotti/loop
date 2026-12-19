// Simulación de paso fijo (60 Hz). Sin imports de three ni del DOM.
import type { Track } from './track';

export const STEP_SECONDS = 1 / 60;

export interface SimState {
  track: Track;
}

export function createSimState(track: Track): SimState {
  return { track };
}

// Sin movimiento todavía: el manejo llega en H1-02.
export function stepSim(_state: SimState, _dt: number): void {}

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
  };
}
