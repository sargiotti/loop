// Botón de sonido con volumen (S-01): uno solo para el lobby y la Carrera. La tecla M hace lo mismo que el botón.
import { onLangChange, t } from './strings';
import { addCss, h, installTheme, svgIcon } from './theme';
import { touchEnabled } from '../input/touch';
import type { GameAudio } from '../audio';

const OPEN_MS = 3000; // en celular, el volumen se vuelve a esconder después de esto

// En la Carrera (PC) el volumen aparece al pasar el mouse; en los menús está en Ajustes.
const CSS = `
.snd{position:fixed;display:flex;align-items:center;gap:12px;height:44px;user-select:none;-webkit-user-select:none;touch-action:none}
.snd .ui-range{flex:none;width:120px}
.snd.off .ui-icon{color:var(--amber)}
.snd.lobby{top:calc(12px + var(--st));right:calc(14px + var(--sr));z-index:21}
.snd.lobby input{display:none}
.snd.race{bottom:16px;left:72px;z-index:16}
.snd.race input{opacity:0;pointer-events:none;transition:opacity .15s}
.snd.race:hover input,.snd.race.open input{opacity:1;pointer-events:auto}
.snd.touch.race{top:calc(8px + var(--st));bottom:auto;left:auto;right:calc(62px + var(--sr));flex-direction:row-reverse}
.snd.touch.race:not(.open) input{display:none}
@media(max-height:480px){.snd.lobby{top:calc(8px + var(--st))}}
`;

const typing = (e: KeyboardEvent): boolean => {
  const el = e.target;
  if (el instanceof HTMLInputElement) return el.type !== 'range' && el.type !== 'checkbox';
  return el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLElement && el.isContentEditable);
};

export function createSoundControl(root: HTMLElement, audio: GameAudio) {
  installTheme();
  addCss(CSS);
  const box = h('div');
  const button = h('button', 'ui-icon');
  button.type = 'button';
  const slider = h('input', 'ui-range');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  box.append(button, slider);
  root.appendChild(box);

  let place: 'lobby' | 'race' = 'lobby';
  let opened = false;
  let closeTimer = 0;
  const draw = (): void => {
    box.className = `ui snd ${place}${touchEnabled() ? ' touch' : ''}${audio.muted ? ' off' : ''}${opened ? ' open' : ''}`;
    button.innerHTML = svgIcon(audio.muted ? 'soundOff' : 'soundOn');
    const label = audio.muted ? t('soundOn') : t('soundOff');
    button.title = touchEnabled() ? label : `${label} (M)`;
    button.setAttribute('aria-label', label);
    slider.setAttribute('aria-label', t('volume'));
    slider.title = t('volume');
    slider.value = String(audio.muted ? 0 : Math.round(audio.volume * 100));
    slider.style.setProperty('--v', `${slider.value}%`);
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
  onLangChange(draw);
  draw();

  return {
    setPlace(p: 'lobby' | 'race'): void {
      place = p;
      opened = false;
      draw();
    },
  };
}
