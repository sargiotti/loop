// Tarjeta: aparece al embocar y muestra cómo viene la Ronda, Hoyo por Hoyo. También se abre desde la pausa y desde el club.
import { onLangChange, t } from '../../ui/strings';
import { addCss, createModal, h } from '../../ui/theme';
import brian from '../../ui/img/char-brian.webp';
import { gfButton, golfStyle } from './style';
import { toPar } from './text';

export interface CardData {
  title: () => string;
  sub: () => string;
  pars: readonly number[];
  strokes: readonly (number | null)[];
  current: number | null; // el Hoyo que se acaba de jugar
}
export interface CardAction { label: () => string; go: () => void }
const NINE = 9;

const CSS = `
.gcard .gf-panel{display:flex;flex-direction:column;gap:clamp(9px,2.6vh,20px);width:min(var(--w),calc(100vw - 16px - var(--sl) - var(--sr)));max-height:calc(100dvh - 12px);padding:clamp(12px,3.6vmin,30px);overflow:auto;touch-action:pan-y}
.gcard-top{display:flex;align-items:center;gap:14px}
.gcard-top img{flex:none;width:clamp(46px,11vmin,72px);aspect-ratio:1;border-radius:12px;object-fit:cover;object-position:50% 15%;background:#cfeaf4}
.gcard-top>div:nth-child(2){min-width:0;flex:1}
.gcard-top p{color:var(--soft);font-size:clamp(15px,2.8vmin,19px)}
.gcard-sum{flex:none;padding:5px clamp(12px,3vmin,24px);border-radius:10px;background:#ffe9b0;text-align:center}
.gcard-sum b{display:block;font:800 clamp(27px,6vmin,40px)/1 var(--gf)}.gcard-sum span{font-size:15px;white-space:nowrap}
.gcard table{width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed;border-radius:10px;overflow:hidden;box-shadow:0 0 0 2px var(--edge);text-align:center;font:700 clamp(15px,2.8vmin,18px)/1 var(--gf);font-variant-numeric:tabular-nums}
.gcard th,.gcard td{padding:0;height:clamp(26px,5vh,34px);font-weight:700}
.gcard thead{background:#dff4f8}
.gcard th:first-child{width:clamp(58px,14vmin,104px);padding-left:clamp(7px,2vmin,14px);text-align:left}
.gcard th.all,.gcard td.all{width:clamp(44px,12vmin,88px)}
.gcard .par{color:var(--soft)}
.gcard .got th,.gcard .got td{height:clamp(36px,7.4vh,52px)}
.gcard .now{background:#fff4d3}.gcard thead .now{background:#ffe5a0}
.gcard .got b{display:inline-grid;place-items:center;width:clamp(25px,6vmin,38px);height:clamp(25px,6vmin,38px);border-radius:9px;font:800 clamp(17px,3.4vmin,22px)/1 var(--gf)}
.gcard .got b.under{background:var(--sun);border-radius:50%}.gcard .got b.over{background:#e6e0ec}
.gcard .got .none{color:#b9acc0}
.gcard-end{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:12px 14px}
.gcard-key{display:flex;gap:16px;margin-right:auto;font-size:15px;color:var(--soft)}
.gcard-key span{display:flex;align-items:center;gap:7px}.gcard-key i{width:18px;height:18px;border-radius:50%;background:var(--sun)}.gcard-key span+span i{border-radius:5px;background:#e6e0ec}
@media(max-width:600px){.gcard-end .gf-btn{flex:1 1 100%}}
@media(max-height:480px){.gcard .gf-panel{gap:9px;padding:10px 18px 12px}.gcard .got th,.gcard .got td{height:32px}.gcard .gf-btn{min-height:46px}}
`;

export function createCard(root: HTMLElement) {
  golfStyle();
  addCss(CSS);
  let last: (() => void) | null = null;
  let leave: () => void = () => {};
  const modal = createModal(root, 'gf gf-modal gcard', () => leave());
  onLangChange(() => modal.isOpen && last?.());

  function nine(d: CardData, from: number): HTMLElement {
    const idx = d.pars.map((_, i) => i).slice(from, from + NINE);
    const sum = (a: readonly (number | null)[]): number => idx.reduce((s, i) => s + (a[i] ?? 0), 0);
    const label = d.pars.length <= NINE ? 'golfTotal' : from ? 'golfBack9' : 'golfFront9';
    const row = (cls: string, name: string, cell: (i: number) => Node | string, all: string): HTMLElement =>
      h('tr', cls, h('th', '', name), ...idx.map((i) => h('td', i === d.current ? 'now' : '', cell(i))), h('td', 'all', all));
    const mark = (i: number): Node => {
      const v = d.strokes[i];
      if (v === null) return h('span', 'none', '–');
      return h('b', v < d.pars[i] ? 'under' : v > d.pars[i] ? 'over' : '', String(v));
    };
    const head = h('tr', '', h('th', '', t('golfHole')), ...idx.map((i) => h('th', i === d.current ? 'now' : '', String(i + 1))), h('th', 'all', t(label)));
    return h('table', '', h('thead', '', head), h('tbody', '', row('par', t('golfPar'), (i) => String(d.pars[i]), String(sum(d.pars))), row('got', t('golfStrokes'), mark, String(sum(d.strokes) || '–'))));
  }

  return {
    get isOpen() {
      return modal.isOpen;
    },
    // `main` es el botón amarillo; Escape hace lo mismo que `other` si hay, o que `main`.
    show(d: CardData, main: CardAction, other: CardAction | null = null): void {
      const pick = (a: CardAction) => (): void => {
        modal.close();
        a.go();
      };
      leave = pick(other ?? main);
      const draw = (): void => {
        const total = d.strokes.reduce<number>((s, v) => s + (v ?? 0), 0);
        const diff = d.strokes.reduce<number>((s, v, i) => s + (v === null ? 0 : v - d.pars[i]), 0);
        const face = h('img');
        face.src = brian;
        face.alt = '';
        const go = gfButton(main.label(), 'sun', pick(main));
        const box = h(
          'div', 'gf-panel',
          h('div', 'gcard-top', face, h('div', '', h('h2', '', d.title()), h('p', '', d.sub())), h('div', 'gcard-sum', h('b', '', toPar(diff)), h('span', '', `${total} ${t(total === 1 ? 'golfStroke' : 'golfStrokes').toLowerCase()}`))),
          ...Array.from({ length: Math.ceil(d.pars.length / NINE) }, (_, k) => nine(d, k * NINE)),
          h('div', 'gcard-end', h('div', 'gcard-key', h('span', '', h('i'), t('golfUnder')), h('span', '', h('i'), t('golfAbove'))), ...(other ? [gfButton(other.label(), 'flat', pick(other))] : []), go),
        );
        box.style.setProperty('--w', d.pars.length > 6 ? '900px' : d.pars.length > 3 || other ? '760px' : '640px');
        modal.el.setAttribute('aria-label', d.title());
        modal.el.replaceChildren(box);
        if (modal.isOpen) go.focus();
        else modal.open(go);
      };
      last = draw;
      draw();
    },
  };
}
