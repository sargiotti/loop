// Tarjeta: aparece al embocar y muestra cómo viene la Ronda, hoyo por hoyo.
import { onLangChange, t } from '../../ui/strings';
import { addCss, button, createModal, h } from '../../ui/theme';
import { scoreTerm } from '../sim/round';
import { termName, toPar } from './text';

export interface CardData { pars: readonly number[]; strokes: readonly (number | null)[]; current: number; title: string }
const PER_ROW = 9;

const CSS = `
.gcard .ui-dialog{width:min(760px,calc(100vw - 20px - var(--sl) - var(--sr)));gap:clamp(10px,2.6vh,22px)}
.gcard-top{display:flex;align-items:flex-end;justify-content:space-between;gap:16px}
.gcard-term{font:italic 800 clamp(40px,11vh,84px)/.95 var(--font);text-transform:uppercase}
.gcard-term.good{color:var(--accent)}
.gcard-sum{text-align:right;flex:none}
.gcard-sum b{display:block;font:italic 800 clamp(36px,9vh,68px)/.95 var(--font)}
.gcard table{width:100%;border-collapse:separate;border-spacing:3px;table-layout:fixed;font-variant-numeric:tabular-nums}
.gcard th{font:600 15px/1.1 var(--font);color:var(--mute);text-transform:uppercase;letter-spacing:.05em;padding:3px 0;text-align:center}
.gcard th:first-child{text-align:left;width:5.4em}
.gcard td{height:clamp(34px,7.6vh,52px);text-align:center;background:rgba(245,242,236,.07);border-radius:7px;font:600 clamp(18px,3.6vh,26px)/1 var(--font)}
.gcard .now{background:rgba(245,242,236,.2)}
.gcard .sum{background:var(--cream);color:var(--ink);font:italic 800 clamp(20px,4vh,30px)/1 var(--font)}
.gcard i{display:inline-grid;place-items:center;width:1.6em;height:1.6em;font-style:italic;font-weight:800;border:2px solid transparent}
.gcard i.under{border-color:var(--accent);border-radius:50%;color:var(--accent)}
.gcard i.eagle{box-shadow:0 0 0 2px rgba(20,22,26,1),0 0 0 4px var(--accent)}
.gcard i.over{border-color:#ff968d;border-radius:5px;color:#ff968d}
.gcard .ui-row{justify-content:flex-end}.gcard .ui-row>.ui-btn{flex:0 1 auto}
@media(max-height:480px){.gcard .ui-dialog{padding:10px 18px 12px}}
`;

export function createCard(root: HTMLElement) {
  addCss(CSS);
  const modal = createModal(root, 'gcard', null);
  let last: (() => void) | null = null;
  onLangChange(() => modal.isOpen && last?.());

  function table(d: CardData, from: number): HTMLElement {
    const idx = d.pars.map((_, i) => i).slice(from, from + PER_ROW);
    const total = from + PER_ROW >= d.pars.length;
    const sumPar = d.pars.reduce((s, p) => s + p, 0);
    const sum = d.strokes.reduce<number>((s, v) => s + (v ?? 0), 0);
    const row = (label: string, cells: (i: number) => Node | string, all: string, cls = ''): HTMLElement =>
      h('tr', '', h('th', '', label), ...idx.map((i) => h('td', i === d.current ? 'now' : '', cells(i))), ...(total ? [h('td', cls, all)] : []));
    const mark = (i: number): Node | string => {
      const v = d.strokes[i];
      if (v === null) return '·';
      const diff = v - d.pars[i];
      return h('i', diff < 0 ? `under${diff < -1 ? ' eagle' : ''}` : diff > 0 ? 'over' : '', String(v));
    };
    return h(
      'table', '',
      h('thead', '', h('tr', '', h('th', '', t('golfHole')), ...idx.map((i) => h('th', '', String(i + 1))), ...(total ? [h('th', '', t('golfTotal'))] : []))),
      h('tbody', '', row(t('golfPar'), (i) => String(d.pars[i]), String(sumPar)), row(t('golfStrokes'), mark, String(sum), 'sum')),
    );
  }

  return {
    get isOpen() {
      return modal.isOpen;
    },
    show(d: CardData, next: { label: () => string; go: () => void }, exit: { label: () => string; go: () => void } | null): void {
      const draw = (): void => {
        const done = d.strokes.map((v, i) => [v, d.pars[i]] as const).filter((p): p is readonly [number, number] => p[0] !== null);
        const diff = done.reduce((s, [v, p]) => s + v - p, 0);
        const own = d.strokes[d.current] ?? 0;
        const term = scoreTerm(own, d.pars[d.current]);
        const box = h('div', 'ui-panel ui-dialog');
        const sum = h('div', 'gcard-sum', h('span', 'ui-label', t('golfVersus')), h('b', '', toPar(diff)));
        const head = h('div', '', h('p', 'ui-label', d.title), h('h2', `gcard-term${own < d.pars[d.current] ? ' good' : ''}`, termName(term, own - d.pars[d.current])));
        box.append(h('div', 'gcard-top', head, sum));
        for (let i = 0; i < d.pars.length; i += PER_ROW) box.append(table(d, i));
        const leave = (f: () => void) => () => {
          modal.close();
          f();
        };
        const go = button(next.label(), 'main', leave(next.go));
        box.append(h('div', 'ui-row', ...(exit ? [button(exit.label(), 'alt', leave(exit.go))] : []), go));
        modal.el.replaceChildren(box);
        if (modal.isOpen) go.focus();
        else modal.open(go);
      };
      last = draw;
      draw();
    },
  };
}
