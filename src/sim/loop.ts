// Simulación de paso fijo (60 Hz). Sin imports de three ni del DOM.

export const STEP_SECONDS = 1 / 60;

export interface SimState {
  angle: number;
}

export function createSimState(): SimState {
  return { angle: 0 };
}

export function stepSim(state: SimState, dt: number): void {
  state.angle += dt * 1.2;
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
  };
}
