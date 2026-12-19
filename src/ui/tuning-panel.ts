import GUI from 'lil-gui';
import { defaultKartConfig, kartConfig } from '../sim/kartConfig';
import type { KartConfig } from '../sim/kartConfig';
import { t } from './strings';

const RANGES: Record<keyof KartConfig, [number, number, number]> = {
  maxSpeed: [5, 80, 0.5],
  accel: [1, 60, 0.5],
  brake: [1, 80, 0.5],
  reverseMax: [1, 30, 0.5],
  drag: [0, 3, 0.01],
  steerRate: [0.2, 6, 0.05],
  steerAtMax: [0, 1.5, 0.01],
  grip: [0, 30, 0.1],
  offTrackMaxSpeed: [2, 40, 0.5],
  wallBounce: [0, 1.5, 0.01],
};

// Panel de ajuste en vivo; se muestra/oculta con la tecla `.
export function createTuningPanel(): void {
  const gui = new GUI({ title: t('tuning') });
  for (const key of Object.keys(RANGES) as (keyof KartConfig)[]) {
    const [min, max, step] = RANGES[key];
    gui.add(kartConfig, key, min, max, step);
  }
  gui.add(
    {
      copy: () => void navigator.clipboard.writeText(JSON.stringify(kartConfig, null, 2)),
    },
    'copy',
  ).name(t('copyConfig'));
  gui.add(
    {
      reset: () => {
        Object.assign(kartConfig, defaultKartConfig);
        gui.controllersRecursive().forEach((c) => c.updateDisplay());
      },
    },
    'reset',
  ).name(t('reset'));

  let visible = true;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Backquote') {
      visible = !visible;
      gui.show(visible);
    }
  });
}
