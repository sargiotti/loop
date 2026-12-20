import type { KartInput } from '../sim/kart';
import { createKeyboard } from './keyboard';
import { createTouch } from './touch';

// Teclado + táctil: gana el valor no nulo; `steer` se suma y se limita a [-1, 1].
export function combineInputs(a: KartInput, b: KartInput): KartInput {
  return {
    throttle: a.throttle || b.throttle,
    brake: a.brake || b.brake,
    steer: Math.max(-1, Math.min(1, a.steer + b.steer)),
    drift: a.drift || b.drift,
    item: a.item || b.item,
  };
}

export function createInput(parent: HTMLElement) {
  const keyboard = createKeyboard();
  const touch = createTouch(parent);
  return {
    touch,
    read: (): KartInput => combineInputs(keyboard.read(), touch.read()),
  };
}
