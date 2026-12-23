// Pausa y ajustes del golf: comparten las filas de sonido.
import { getLang, LANGS, setLang, t } from '../../ui/strings';
import { addCss, createModal, h, segmented } from '../../ui/theme';
import type { GolfAudio } from '../audio';
import { gfButton, golfStyle } from './style';

const CSS = `
.gopt .gf-panel{display:flex;flex-direction:column;gap:12px;width:min(420px,calc(100vw - 20px));max-height:calc(100dvh - 12px);padding:clamp(14px,4vmin,28px);overflow:auto;touch-action:pan-y}
.gopt h2{text-align:center;margin-bottom:2px}
.gopt-row{display:flex;align-items:center;gap:16px;min-height:44px}.gopt-row>span{flex:none;width:76px}
.gopt-keys{font-size:15px;line-height:1.35;color:var(--soft);text-align:center}
.touch .gopt-keys{display:none}
@media(max-height:480px){.gopt .gf-panel{display:grid;grid-template-columns:1fr 1fr;gap:9px 12px;width:min(640px,calc(100vw - 20px));padding:12px 18px}.gopt h2,.gopt-row,.gopt-keys,.gopt .sun:last-child{grid-column:1/-1}.gopt .gf-btn{min-height:46px;font-size:18px}}
`;
export interface PauseActions { resume(): void; card(): void; restart(): void; club(): void }

export function createOptions(root: HTMLElement, audio: GolfAudio) {
  golfStyle();
  addCss(CSS);
  const sound = (): HTMLElement => {
    const range = h('input', 'ui-range');
    range.type = 'range';
    range.min = '0';
    range.max = '100';
    range.setAttribute('aria-label', t('golfSounds'));
    const show = (): void => {
      range.value = String(audio.muted ? 0 : Math.round(audio.volume * 100));
      range.style.setProperty('--v', `${range.value}%`);
    };
    range.addEventListener('input', () => {
      audio.setVolume(Number(range.value) / 100);
      range.style.setProperty('--v', `${range.value}%`);
    });
    range.addEventListener('change', () => audio.play('club', 0.6)); // se escucha cómo quedó
    show();
    return h('div', 'gopt-row', h('span', '', t('golfSounds')), range);
  };
  let onEscape: () => void = () => {};
  const modal = createModal(root, 'gf gf-modal gopt', () => onEscape());
  const open = (title: string, first: HTMLElement, ...rest: HTMLElement[]): void => {
    modal.el.setAttribute('aria-label', title);
    modal.el.replaceChildren(h('div', 'gf-panel', h('h2', '', title), first, ...rest));
    if (modal.isOpen) first.focus();
    else modal.open(first);
  };
  const leave = (f: () => void) => (): void => {
    modal.close();
    f();
  };
  return {
    get isOpen() {
      return modal.isOpen;
    },
    pause(a: PauseActions): void {
      onEscape = leave(a.resume);
      open(
        t('golfPause'), gfButton(t('resume'), 'sun', leave(a.resume)),
        gfButton(t('golfSeeCard'), 'flat', leave(a.card), 'card', '#dff4e4'), gfButton(t('golfRestart'), 'flat', leave(a.restart), 'again', '#dcf1f8'), gfButton(t('golfToClub'), 'flat', leave(a.club), 'home', '#fdebdc'),
        sound(), h('p', 'gopt-keys', t('golfHelp')),
      );
    },
    settings(): void {
      onEscape = leave(() => {});
      const lang = segmented(t('language'), LANGS, getLang(), (v) => {
        setLang(v);
        this.settings();
      });
      open(t('settings'), gfButton(t('golfDone'), 'sun', leave(() => {})), h('div', 'gopt-row', h('span', '', t('language')), lang), sound());
      // El botón va al final, donde se lo busca.
      modal.el.firstElementChild!.append(modal.el.querySelector('.sun')!);
    },
  };
}
