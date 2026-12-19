// Simulación de paso fijo (60 Hz). Sin imports de three ni del DOM.
import type { Track } from './track';
import { createKart, NO_INPUT, stepKart } from './kart';
import type { KartInput, KartState } from './kart';
import { kartConfig } from './kartConfig';

export const STEP_SECONDS = 1 / 60;

export interface SimState {
  track: Track;
  kart: KartState;
  prevKart: KartState; // estado del paso anterior, para interpolar al renderizar
  input: KartInput;
}

export function createSimState(track: Track): SimState {
  const kart = createKart(track);
  return { track, kart, prevKart: { ...kart }, input: { ...NO_INPUT } };
}

export function stepSim(state: SimState, dt: number): void {
  Object.assign(state.prevKart, state.kart);
  stepKart(state.kart, state.input, state.track, kartConfig, dt);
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
