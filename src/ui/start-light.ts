import naveSheet from './img/start-nave.webp';
import kuroSheet from './img/start-kuro.webp';
import bahiaSheet from './img/start-bahia.webp';
import islaSheet from './img/start-isla.webp';
import type { RacePhase } from '../sim/race';

// Semáforo de largada (R-01): sprite 2D que baja con la cuenta, prende una luz por segundo, se pone verde y se va.
// Hojas de tools/semaforos.mjs: 4 cuadros de animación × 5 filas (0..3 luces rojas, y verde).
const SHEETS: Record<string, string> = { 'nave-quemada': naveSheet, 'kuro-city': kuroSheet, 'bahia-coral': bahiaSheet, 'isla-viaje': islaSheet };
const FPS = 9;
const DROP = 0.45; // s de bajada
const STAY = 0.7; // s en verde antes de irse
const LEAVE = 0.5; // s de subida

export const startLightCss = `
.start-light{position:absolute;top:var(--st);left:50%;width:min(39vh,320px);aspect-ratio:1;margin-left:calc(min(39vh,320px)/-2);background-size:400% 500%;transform-origin:50% -20%;will-change:transform;display:none}
.touch .start-light{width:52vh;margin-left:-26vh}`;

export function createStartLight(): { el: HTMLElement; update(trackId: string, phase: RacePhase, countdownLeft: number, raceTime: number, dt: number): boolean } {
  const el = document.createElement('div');
  el.className = 'start-light';
  let clock = 0;
  let shown = 0; // s desde que empezó a bajar
  let sheet = '';
  let cell = '';
  let visible = false;
  // Las hojas se piden al armar el HUD: si no, la primera largada la mostraría tarde.
  for (const src of Object.values(SHEETS)) new Image().src = src;
  return {
    el,
    // true: la Pista tiene semáforo (el HUD no muestra los números).
    update(trackId, phase, countdownLeft, raceTime, dt) {
      const src = SHEETS[trackId];
      const on = !!src && (phase === 'countdown' || (phase === 'racing' && raceTime < STAY + LEAVE));
      if (on !== visible) {
        visible = on;
        shown = 0;
        el.style.display = on ? 'block' : '';
      }
      if (!on) return !!src;
      if (src !== sheet) el.style.backgroundImage = `url(${(sheet = src)})`;
      clock += dt;
      shown += dt;
      const green = phase === 'racing';
      const row = green ? 4 : Math.max(1, Math.min(3, 4 - Math.ceil(countdownLeft)));
      const next = `${((Math.floor(clock * FPS) % 4) * 100) / 3}% ${(green || shown > DROP * 0.7 ? row : 0) * 25}%`;
      if (next !== cell) el.style.backgroundPosition = cell = next;
      // Baja pasándose un poco, se hamaca apenas y sube acelerando.
      const d = Math.min(1, shown / DROP) - 1;
      const down = 1 + 2.7 * d * d * d + 1.7 * d * d;
      const up = green ? Math.max(0, (raceTime - STAY) / LEAVE) : 0;
      const y = (down - 1 - up * up * 1.1) * 110;
      const tilt = Math.sin(clock * 2.1) * 1.8 + Math.sin(shown * 9) * 7 * Math.exp(-shown * 3);
      el.style.transform = `translateY(${y.toFixed(2)}%) rotate(${tilt.toFixed(2)}deg)`;
      return true;
    },
  };
}
