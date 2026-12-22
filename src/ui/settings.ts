// Ajustes (U-01): sonido, idioma, calidad y aceleración automática. Se abre desde el menú y desde la pausa.
import { detectQuality, getQualityChoice, quality, qualityForced, setQualityChoice } from '../render/quality';
import type { QualityChoice } from '../render/quality';
import { getSpeedLines, setSpeedLines } from '../render/rush';
import { getAutoAccel, setAutoAccel, touchEnabled } from '../input/touch';
import type { GameAudio } from '../audio';
import { getLang, LANGS, onLangChange, setLang, t } from './strings';
import { addCss, button, createModal, h, segmented, svgIcon } from './theme';

const CSS = `
.set-row{display:grid;grid-template-columns:minmax(0,7.2em) minmax(0,1fr);align-items:center;gap:6px 14px}
.set-row>.set-note{grid-column:2}
.set-sound{display:flex;align-items:center;gap:14px}
.set-note{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;font-size:17px;color:var(--mute)}
.set-note .ui-btn{font-size:18px;min-height:44px;padding:4px 16px}
.set-head{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-right:6px}
@media(max-width:420px){.set-row{grid-template-columns:1fr}.set-row>.set-note{grid-column:1}}
@media(max-height:480px){.set-row{gap:4px 12px}.set .ui-dialog{padding-bottom:9px;gap:7px}.set-note{font-size:15px}}
`;

export interface Settings {
  open(opts: { canReload: boolean }): void; // canReload: sin una Carrera ni una Sala que perder
  close(): void;
}

export function createSettings(root: HTMLElement, audio: GameAudio): Settings {
  addCss(CSS);
  let canReload = false;
  const modal = createModal(root, 'set', () => modal.close());
  let drawSound: () => void = () => {};
  audio.onChange(() => drawSound());

  const row = (label: string, ...kids: Node[]): HTMLElement => h('div', 'set-row', h('span', 'ui-label', label), ...kids);

  function build(): void {
    const mute = h('button', 'ui-icon');
    mute.type = 'button';
    mute.addEventListener('click', () => audio.toggleMuted());
    const range = h('input', 'ui-range');
    range.type = 'range';
    range.min = '0';
    range.max = '100';
    range.setAttribute('aria-label', t('volume'));
    range.addEventListener('input', () => audio.setVolume(Number(range.value) / 100));
    drawSound = () => {
      const label = audio.muted ? t('soundOn') : t('soundOff');
      mute.innerHTML = svgIcon(audio.muted ? 'soundOff' : 'soundOn');
      mute.title = label;
      mute.setAttribute('aria-label', label);
      range.value = String(audio.muted ? 0 : Math.round(audio.volume * 100));
      range.style.setProperty('--v', `${range.value}%`);
    };
    drawSound();

    const music = h('input', 'ui-range');
    music.type = 'range';
    music.min = '0';
    music.max = '100';
    music.setAttribute('aria-label', t('musicVolume'));
    const drawMusic = (): void => {
      music.value = String(Math.round(audio.musicVolume * 100));
      music.style.setProperty('--v', `${music.value}%`);
    };
    music.addEventListener('input', () => {
      audio.setMusicVolume(Number(music.value) / 100);
      drawMusic();
    });
    drawMusic();

    const note = h('div', 'set-note');
    const drawNote = (): void => {
      note.replaceChildren();
      if (qualityForced()) note.append(t('qualityForced'));
      else if (detectQuality() !== quality.level) note.append(canReload ? button(t('applyNow'), 'main', () => location.reload()) : t('qualityLater'));
      note.style.display = note.childNodes.length ? '' : 'none';
    };
    drawNote();
    const levels: [QualityChoice, string][] = [['auto', t('qualityAuto')], ['high', t('qualityHigh')], ['low', t('qualityLow')]];
    const pickQuality = (v: QualityChoice): void => {
      setQualityChoice(v);
      drawNote();
    };

    const done = button(t('close'), 'main', () => modal.close());
    const box = h('div', 'ui-panel ui-dialog',
      h('div', 'set-head', h('h2', 'ui-title', t('settings')), done),
      row(t('sound'), h('div', 'set-sound', mute, range)),
      row(t('music'), h('div', 'set-sound', music)),
      row(t('language'), segmented(t('language'), LANGS, getLang(), setLang)),
      row(t('quality'), segmented(t('quality'), levels, getQualityChoice(), pickQuality), note),
      row(t('speedLines'), segmented(t('speedLines'), [['on', t('on')], ['off', t('off')]], getSpeedLines() ? 'on' : 'off', (v: string) => setSpeedLines(v === 'on'))),
    );
    if (touchEnabled()) {
      const pick = (v: string): void => setAutoAccel(v === 'on');
      box.append(row(t('autoAccelerate'), segmented(t('autoAccelerate'), [['on', t('on')], ['off', t('off')]], getAutoAccel() ? 'on' : 'off', pick)));
    }
    modal.el.setAttribute('aria-label', t('settings'));
    modal.el.replaceChildren(box);
  }

  // Al cambiar el idioma se arma de nuevo, con el foco en el idioma elegido.
  onLangChange(() => {
    if (!modal.isOpen) return;
    build();
    [...modal.el.querySelectorAll<HTMLInputElement>('input[type=radio]:checked')][0]?.focus();
  });

  return {
    open(opts): void {
      canReload = opts.canReload;
      build();
      modal.open(modal.el.querySelector<HTMLElement>('.ui-icon'));
    },
    close: () => modal.close(),
  };
}
