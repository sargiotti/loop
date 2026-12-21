// Pantalla de carga (P-04): tapa el juego mientras la Pista carga y, en red, mientras el Anfitrión espera a los demás.
// Solo HTML y CSS. No decide nada: la escena dice si está lista y la sesión, a quién se espera.
import { t } from './strings';
import type { StringKey } from './strings';
import { installTheme } from './theme';
import { touchEnabled } from '../input/touch';
import { START_FADE_MS } from '../net/protocol';

const LATE_WAIT_MS = 1000; // si se vuelve a correr la misma Pista, la pantalla solo aparece si la espera pasa de esto

export interface LoadingView {
  trackKey: StringKey; // nombre de la Pista
  progress: number; // 0..1
  ready: boolean; // la escena está completa
  waiting: { names: string[]; seconds: number | null } | null; // en red: a quién se espera; null: ya se larga
}

const CSS = `
.ld{position:fixed;inset:0;display:none;overflow:hidden;color:var(--cream);background:var(--dark);
  font:italic 800 16px/1.2 var(--font);transition:opacity ${START_FADE_MS}ms ease-out;touch-action:none}
.ld::before{content:"";position:absolute;inset:0;background:radial-gradient(var(--ink) 26%,transparent 29%) 0 0/14px 14px;
  -webkit-mask-image:linear-gradient(115deg,#000 5%,transparent 60%);mask-image:linear-gradient(115deg,#000 5%,transparent 60%)}
.ld-slash{position:absolute;left:-10%;right:-10%;top:74%;height:60%;background:var(--ink);border-top:clamp(5px,1.4vh,10px) solid var(--amber);transform:rotate(-6deg)}
.ld-box{position:absolute;left:8%;right:8%;top:44%;transform:translateY(-50%)}
.ld-note{font-size:clamp(16px,4vh,26px);letter-spacing:.12em;text-transform:uppercase;color:var(--amber);text-shadow:2px 2px 0 var(--ink)}
.ld-name{font-size:clamp(42px,min(19vh,11vw),140px);line-height:1.05;text-transform:uppercase;margin:.02em 0 .2em;
  -webkit-text-stroke:.09em var(--ink);paint-order:stroke fill;text-shadow:.06em .07em 0 var(--ink)}
.ld-bar{height:clamp(18px,5vh,32px);background:var(--grey);border:4px solid var(--ink);outline:2px solid var(--cream);transform:skewX(-18deg);overflow:hidden}
.ld-fill{height:100%;background:linear-gradient(#ffc987 0 38%,#ff8a2a 38%);border-right:4px solid var(--ink);transform-origin:0 50%;transition:transform .2s ease-out}
.ld-wait{min-height:3.2em;margin-top:.9em;font-size:clamp(17px,4.4vh,28px);line-height:1.35;overflow-wrap:anywhere;text-shadow:2px 2px 0 var(--ink)}
.ld-wait span{display:block;color:var(--amber);font-size:.8em}
`;

export function createLoadingScreen(root: HTMLElement) {
  installTheme();
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const el = (cls: string, parent: HTMLElement): HTMLDivElement => {
    const d = document.createElement('div');
    d.className = cls;
    parent.appendChild(d);
    return d;
  };
  const screen = el('ld', root);
  // Encima del HUD y del panel de manejo (lil-gui usa 1001); en celular, debajo del cartel de girar el teléfono.
  screen.style.zIndex = touchEnabled() ? '30' : '1002';
  el('ld-slash', screen);
  const box = el('ld-box', screen);
  const note = el('ld-note', box);
  const name = el('ld-name', box);
  const bar = el('ld-bar', box);
  bar.setAttribute('role', 'progressbar');
  const fill = el('ld-fill', bar);
  const wait = el('ld-wait', box);
  wait.setAttribute('role', 'status');
  const who = document.createTextNode('');
  const seconds = document.createElement('span');
  wait.append(who, seconds);

  let state: 'off' | 'on' | 'fading' = 'off';
  let fadeEnd = 0;
  let shown = 0; // avance mostrado: la barra nunca retrocede
  let waitSince: number | null = null;

  const show = (): void => {
    if (state === 'off') {
      shown = 0;
      setText(who, '');
      setText(seconds, '');
    }
    setText(note, t('loadingTrack'));
    state = 'on';
    screen.style.display = 'block';
    screen.style.opacity = '1';
  };
  const setText = (node: { textContent: string | null }, text: string): void => {
    if (node.textContent !== text) node.textContent = text;
  };

  return {
    // Mientras tapa (o se está yendo) no se corre ni se leen los controles.
    get covering(): boolean {
      return state !== 'off';
    },
    show,
    hide(): void {
      state = 'off';
      waitSince = null;
      screen.style.display = 'none';
    },
    // Una vez por frame. `now` en ms.
    update(view: LoadingView, now: number): void {
      const { ready, waiting } = view;
      if (!waiting) waitSince = null;
      else waitSince ??= now;
      if (state === 'off') {
        if (!ready || (waitSince !== null && now - waitSince > LATE_WAIT_MS)) show();
        else return;
      }
      if (!ready || waiting) show();
      else if (state === 'on') {
        state = 'fading';
        fadeEnd = now + START_FADE_MS;
        screen.style.opacity = '0';
      } else if (now >= fadeEnd) {
        this.hide();
        return;
      }
      shown = Math.max(shown, view.progress);
      setText(name, t(view.trackKey));
      fill.style.transform = `scaleX(${shown.toFixed(3)})`;
      bar.setAttribute('aria-valuenow', String(Math.round(shown * 100)));
      if (state === 'fading') return; // el texto no cambia mientras se va
      // A quién se espera solo le importa al que ya cargó.
      if (!ready) {
        setText(who, '');
        setText(seconds, '');
      } else if (waiting?.names.length) {
        setText(who, t('waitingFor').replace('{names}', waiting.names.join(', ')));
        setText(seconds, waiting.seconds === null ? '' : t('startsWithin').replace('{s}', String(waiting.seconds)));
      }
    },
  };
}
