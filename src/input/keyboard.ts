import type { KartInput } from '../sim/kart';

export function createKeyboard() {
  const down = new Set<string>();
  const GAME_KEYS = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyE', 'ControlLeft', 'ControlRight']);
  window.addEventListener('keydown', (e) => {
    // No robar teclas a un campo ni a un botón con el foco (menús, pausa, resultados, panel de ajuste).
    if (e.target instanceof Element && e.target.closest('input,button,select,textarea,dialog,main')) return;
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    down.add(e.code);
  });
  window.addEventListener('keyup', (e) => down.delete(e.code));
  window.addEventListener('blur', () => down.clear());

  const any = (...codes: string[]) => codes.some((c) => down.has(c));
  return {
    read(): KartInput {
      const left = any('KeyA', 'ArrowLeft');
      const right = any('KeyD', 'ArrowRight');
      return {
        throttle: any('KeyW', 'ArrowUp') ? 1 : 0,
        brake: any('KeyS', 'ArrowDown') ? 1 : 0,
        steer: (left ? 1 : 0) - (right ? 1 : 0),
        drift: any('ShiftLeft', 'ShiftRight', 'Space'),
        item: any('KeyE', 'ControlLeft', 'ControlRight'),
      };
    },
  };
}
