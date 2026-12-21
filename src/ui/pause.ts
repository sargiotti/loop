// Menú de pausa (U-02). No decide si la Carrera se congela: eso lo sabe el motor (práctica sí, en una Sala no).
import { onLangChange, t } from './strings';
import type { StringKey } from './strings';
import { addCss, button, confirmDialog, createModal, h } from './theme';
import type { Settings } from './settings';

// Lo que ofrece la pausa en cada modo.
export interface PauseMenu {
  noteKey?: StringKey; // en una Sala: la Carrera sigue
  onRestart?: () => void; // solo práctica
  onExit: () => void;
  exitKey: StringKey;
  askExit?: boolean; // Anfitrión: salir termina la Carrera de todos
}

const CSS = `
.pause .ui-dialog{width:min(420px,calc(100vw - 24px))}
.pause .ui-btn{font-size:26px}
.pause p{line-height:1.2}
@media(max-height:480px){.pause .ui-btn{font-size:21px}}
`;

export function createPause(root: HTMLElement, settings: Settings, onChange: (open: boolean) => void) {
  addCss(CSS);
  let menu: PauseMenu | null = null;
  let closeAsk: (() => void) | null = null;
  const close = (): void => {
    if (!modal.isOpen) return;
    closeAsk?.();
    closeAsk = null;
    settings.close();
    modal.close();
    onChange(false);
  };
  const modal = createModal(root, 'pause', close);

  function build(m: PauseMenu): HTMLElement {
    const resume = button(t('resume'), 'main', close);
    const box = h('div', 'ui-panel ui-dialog', h('h2', 'ui-title', t('pause')));
    if (m.noteKey) box.append(h('p', '', t(m.noteKey)));
    box.append(resume);
    if (m.onRestart) {
      const restart = m.onRestart;
      box.append(button(t('restart'), 'alt', () => {
        close();
        restart();
      }));
    }
    box.append(button(t('settings'), 'alt', () => settings.open({ canReload: false })));
    box.append(button(t(m.exitKey), 'danger', () => {
      if (!m.askExit) return m.onExit();
      closeAsk = confirmDialog(root, { title: t('endRaceAsk'), text: t('endRaceText'), yes: t(m.exitKey), no: t('stay'), onYes: m.onExit });
    }));
    modal.el.setAttribute('aria-label', t('pause'));
    modal.el.replaceChildren(box);
    return resume;
  }
  onLangChange(() => {
    if (modal.isOpen && menu) build(menu);
  });

  return {
    get isOpen(): boolean {
      return modal.isOpen;
    },
    open(m: PauseMenu): void {
      if (modal.isOpen) return;
      menu = m;
      modal.open(build(m));
      onChange(true);
    },
    close,
  };
}
