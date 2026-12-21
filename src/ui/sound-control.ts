// Botón de sonido con volumen (S-01): uno solo para el lobby y la Carrera. La tecla M hace lo mismo que el botón.
import { t } from './strings';
import { touchEnabled } from '../input/touch';
import type { GameAudio } from '../audio';

const OPEN_MS = 3000; // en celular, el volumen se vuelve a esconder después de esto

// Clases y no estilos en línea: en la Carrera el volumen aparece al pasar el mouse.
const CSS = `
.snd{position:fixed;display:flex;align-items:center;gap:8px;height:40px;border-radius:8px;color:#fff;user-select:none;-webkit-user-select:none;touch-action:none}
.snd button{width:40px;height:40px;padding:0;border:2px solid #666;border-radius:8px;background:rgba(0,0,0,.45);color:inherit;cursor:pointer;display:grid;place-items:center}
.snd button:focus-visible{outline:2px solid #ffd400}
.snd svg{width:24px;height:24px;display:block}
.snd input{width:110px;height:32px;margin:0;accent-color:#ffd400;cursor:pointer;touch-action:none}
.snd.off button{color:#ff8a80}
.snd.lobby{top:12px;right:12px;flex-direction:row-reverse;z-index:21}
.snd.race{bottom:56px;left:8px;z-index:16}
.snd.race input{opacity:0;pointer-events:none;transition:opacity .15s}
.snd.race:hover input,.snd.race.open input{opacity:1;pointer-events:auto}
.snd.touch{height:44px}
.snd.touch button{width:44px;height:44px}
.snd.touch input{width:130px;height:44px}
.snd.touch.race{top:32px;bottom:auto;left:auto;right:max(8px,env(safe-area-inset-right));flex-direction:row-reverse}
`;
const SPEAKER = '<path d="M3 9v6h4l5 4V5L7 9z" fill="currentColor"/>';
const line = (d: string): string => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`;
const svg = (body: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON_ON = svg(SPEAKER + line('M15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.2a8.2 8.2 0 0 1 0 11.6'));
const ICON_OFF = svg(SPEAKER + line('M16 9.5l5 5M21 9.5l-5 5'));

const typing = (e: KeyboardEvent): boolean => {
  const el = e.target;
  if (el instanceof HTMLInputElement) return el.type !== 'range' && el.type !== 'checkbox';
  return el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLElement && el.isContentEditable);
};

export function createSoundControl(root: HTMLElement, audio: GameAudio) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const box = document.createElement('div');
  const button = document.createElement('button');
  button.type = 'button';
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  slider.setAttribute('aria-label', t('volume'));
  slider.title = t('volume');
  box.append(button, slider);
  root.appendChild(box);

  let place: 'lobby' | 'race' = 'lobby';
  let opened = false;
  let closeTimer = 0;
  const draw = (): void => {
    box.className = `snd ${place}${touchEnabled() ? ' touch' : ''}${audio.muted ? ' off' : ''}${opened ? ' open' : ''}`;
    button.innerHTML = audio.muted ? ICON_OFF : ICON_ON;
    const label = audio.muted ? t('soundOn') : t('soundOff');
    button.title = touchEnabled() ? label : `${label} (M)`;
    button.setAttribute('aria-label', label);
    slider.value = String(audio.muted ? 0 : Math.round(audio.volume * 100));
  };
  const openFor = (ms: number): void => {
    opened = true;
    window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(() => {
      opened = false;
      draw();
    }, ms);
  };

  button.addEventListener('click', () => {
    // En celular, durante la Carrera, el primer toque muestra el volumen y el segundo silencia.
    if (touchEnabled() && place === 'race') {
      const first = !opened;
      openFor(OPEN_MS);
      if (first) return draw();
    }
    audio.toggleMuted();
  });
  slider.addEventListener('input', () => {
    if (place === 'race') openFor(OPEN_MS);
    audio.setVolume(Number(slider.value) / 100);
  });
  // Con el foco acá, Espacio y las flechas no llegarían al kart.
  const release = (): void => {
    if (place !== 'race') return;
    button.blur();
    slider.blur();
  };
  box.addEventListener('click', release);
  slider.addEventListener('change', release);
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    audio.toggleMuted();
  });
  audio.onChange(draw);
  draw();

  return {
    setPlace(p: 'lobby' | 'race'): void {
      place = p;
      opened = false;
      draw();
    },
  };
}
