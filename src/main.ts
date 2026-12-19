import { createFixedStepLoop, createSimState, stepSim } from './sim/loop';
import { createScene } from './render/scene';
import { t } from './ui/strings';

const scene = createScene(document.body);
const state = createSimState();
const loop = createFixedStepLoop((dt) => stepSim(state, dt));

const overlay = document.createElement('div');
overlay.style.cssText =
  'position:fixed;top:8px;left:8px;padding:4px 8px;border-radius:4px;' +
  'background:rgba(0,0,0,0.5);color:#fff;font:14px monospace;pointer-events:none;';
overlay.textContent = t('title');
document.body.appendChild(overlay);

let last = performance.now();
let frames = 0;
let fpsWindow = 0;

function frame(now: number): void {
  const dt = now - last;
  last = now;

  loop.advance(dt);
  scene.render(state.angle);

  frames++;
  fpsWindow += dt;
  if (fpsWindow >= 500) {
    const fps = Math.round((frames * 1000) / fpsWindow);
    overlay.textContent = `${t('title')} · ${fps} ${t('fps')}`;
    frames = 0;
    fpsWindow = 0;
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
