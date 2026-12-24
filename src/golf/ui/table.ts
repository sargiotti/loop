// La tabla de una Ronda con amigos (G-11): chica al costado mientras se juega, y entera al embocar o desde la pausa. Se actualiza sola.
import { onLangChange, t } from '../../ui/strings';
import { addCss, createModal, h } from '../../ui/theme';
import { standings } from '../net/party';
import type { Party, Row } from '../net/party';
import { nameList, parsOf, stillPlaying } from './friends';
import { gfButton, golfStyle, ICON, seatDot } from './style';
import { toPar } from './text';
import type { CardAction } from './card';

const HOLES_SHOWN = 9; // con más, solo los totales

const CSS = `
.gst{position:fixed;z-index:5;left:calc(var(--p) + var(--sl));top:calc(var(--p) + var(--st) + 62px);display:flex;flex-direction:column;align-items:flex-start;gap:8px;pointer-events:none;transition:opacity .25s}
.gst.off{opacity:0;visibility:hidden}
.gst-list{display:grid;grid-template-columns:auto auto minmax(0,112px) auto auto;align-items:center;gap:0 9px;padding:7px 14px 7px 11px;border:0;background:rgba(255,253,249,.86);color:var(--plum);font:700 16px/1 var(--gf);text-align:left;cursor:pointer;pointer-events:auto}
.gst-list span{height:25px;line-height:26px;white-space:nowrap}.gst-list .n{overflow:hidden;text-overflow:ellipsis}
.gst-list .p,.gst-list .o{color:var(--soft);font-size:14px}.gst-list .v{text-align:right;font-weight:800;font-variant-numeric:tabular-nums}.gst-list .me{font-weight:800}.gst-list .gone{opacity:.45}
.gst-list .gf-dot{width:13px;height:13px}
.gst-say{display:flex;align-items:center;gap:8px;max-width:calc(100vw - 24px);animation:gfin .22s ease-out}
.gst-chip{display:inline-flex;align-items:center;gap:7px;padding:0 12px;border:0;color:var(--plum);font:800 19px/1 var(--gf);cursor:pointer;touch-action:manipulation}
.gst-chip svg{display:block;width:22px;height:22px}
html:not(.touch) .gst-chip{display:none}
.touch .gst-list{display:none}.touch .gst{top:calc(var(--p) + var(--st) + 54px)}.touch .gst-say{min-height:30px;font-size:14px}
.touch .gst-chip{min-height:44px;font-size:16px}
@media(max-width:700px) and (orientation:portrait){.touch .gst{top:calc(var(--p) + var(--st) + 92px)}}

.gtab .gf-panel{display:flex;flex-direction:column;gap:clamp(9px,2.4vh,18px);width:min(var(--w,700px),calc(100vw - 16px - var(--sl) - var(--sr)));max-height:calc(100dvh - 12px);padding:clamp(12px,3.6vmin,30px);overflow:auto;touch-action:pan-y}
.gtab-top{text-align:center}.gtab-top p{margin-top:4px;color:var(--soft);font-size:clamp(15px,2.8vmin,19px)}
.gtab table{width:100%;border-collapse:separate;border-spacing:0 5px;font:700 clamp(16px,2.8vmin,19px)/1.1 var(--gf);font-variant-numeric:tabular-nums;text-align:center}
.gtab th{padding:0 3px 2px;color:var(--soft);font-size:15px;font-weight:700}.gtab th:nth-child(2){text-align:left}
.gtab td{height:clamp(38px,7vh,50px);padding:0 3px;background:#f3f6fa}
.gtab td:first-child{width:46px;padding-left:8px;border-radius:10px 0 0 10px;font-weight:800}.gtab td:last-child{width:60px;border-radius:0 10px 10px 0;padding-right:8px;font-weight:800;font-size:1.15em}
.gtab .me td{background:#fff4d3}.gtab .gone td{opacity:.6}
.gtab .who{text-align:left;max-width:0;width:34%}.gtab .who div{display:flex;align-items:center;gap:9px;min-width:0}.gtab .who p{min-width:0;line-height:1.1}
.gtab .who b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800}.gtab .who small{display:block;font-size:14px;white-space:nowrap}
.gtab .h{width:34px}.gtab .h b{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:8px;font-weight:800}
.gtab .h b.under{background:var(--sun);border-radius:50%}.gtab .h b.over{background:#e1dae8}.gtab .h .now{color:var(--blue)}.gtab .h .none{color:#b9acc0}
.gtab-end{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:10px 14px}.gtab-end p{flex:1 1 200px;color:var(--soft);font-size:16px}
@media(max-width:600px){.gtab .gf-panel{padding:14px 10px}.gtab-end .gf-btn{flex:1 1 100%}.gtab td{padding:0 1px}.gtab td:first-child{width:34px;padding-left:4px}.gtab td:last-child{width:46px;padding-right:4px}.gtab .h{width:27px}.gtab .h b{width:24px;height:24px}.gtab .who small{font-size:13px}.gtab .many .t{display:none}}
@media(max-height:480px){.gtab .gf-panel{gap:7px;padding:9px 18px}.gtab td{height:32px}.gtab table{border-spacing:0 3px}.gtab .gf-btn{min-height:44px}}
`;
const rank = (r: Row): string => (r.progress?.done.length ? t('golfPlace').replace('{n}', String(r.place)) : '–');

export interface TableView {
  title: () => string; // vacío: quién ganó, cuando terminaron todos
  sub: () => string;
  main: CardAction;
}

// `slot`: la barra de arriba de la pantalla de juego; en celular va ahí el botón con el puesto.
export function createTable(root: HTMLElement, slot: HTMLElement, open: () => void) {
  golfStyle();
  addCss(CSS);
  const list = h('button', 'gf-panel gst-list');
  const chip = h('button', 'gf-panel gst-chip');
  for (const b of [list, chip]) {
    b.type = 'button';
    b.tabIndex = -1; // el teclado juega
    b.addEventListener('click', open);
  }
  const side = h('div', 'gf gst off', list);
  root.append(side);
  let party: Party | null = null;
  let view: TableView | null = null;
  let onEscape: () => void = () => {};
  let sayUntil = 0;
  const modal = createModal(root, 'gf gf-modal gtab', () => onEscape());
  // Los botones quedan siempre los mismos: si se rehicieran cuando un amigo avanza, se perdería un toque a medio hacer.
  const top = h('div', 'gtab-top');
  const grid = h('table');
  const note = h('p');
  const again = gfButton('', 'flat', () => location.reload());
  const main = gfButton('', 'sun', () => close());
  const box = h('div', 'gf-panel', top, grid, h('div', 'gtab-end', note, again, main));
  modal.el.append(box);

  function drawSide(rows: Row[]): void {
    list.setAttribute('aria-label', t('golfTable'));
    list.replaceChildren(...rows.flatMap((r) => {
      const cls = `${r.me ? ' me' : ''}${r.online ? '' : ' gone'}`;
      return [h('span', `p${cls}`, rank(r)), seatDot(r.seat.slot), h('span', `n${cls}`, r.seat.name), h('span', `o${cls}`, r.finished ? '⚑' : r.progress ? `${t('golfHole')[0]}${r.progress.hole + 1}` : ''), h('span', `v${cls}`, r.progress?.done.length ? toPar(r.versus) : '–')];
    }));
    const own = rows.find((r) => r.me);
    // Hasta terminar el primer Hoyo no hay puesto: queda el dibujo de los amigos.
    const face = h('i');
    face.innerHTML = ICON.friends;
    chip.replaceChildren(...(own ? [seatDot(own.seat.slot), own.progress?.done.length ? rank(own) : face] : []));
    chip.setAttribute('aria-label', t('golfTable'));
  }
  function row(r: Row, pars: readonly number[]): HTMLElement {
    const g = r.progress;
    const doing = r.finished ? t('golfFinished') : !r.online ? t('golfAway') : g ? `${t('golfHole')} ${g.hole + 1}` : '';
    const cells = pars.length > HOLES_SHOWN ? [] : pars.map((par, i) => {
      const v = g?.done[i];
      if (v !== undefined) return h('td', 'h', h('b', v < par ? 'under' : v > par ? 'over' : '', String(v)));
      return h('td', 'h', g && i === g.hole && r.online ? h('span', 'now', '●') : h('span', 'none', '–'));
    });
    return h('tr', `${r.me ? 'me' : ''}${r.online || r.finished ? '' : ' gone'}`, h('td', '', rank(r)), h('td', 'who', h('div', '', seatDot(r.seat.slot), h('p', '', h('b', '', r.seat.name), h('small', '', doing)))), ...cells, h('td', 't', String(r.total || '–')), h('td', '', g?.done.length ? toPar(r.versus) : '–'));
  }
  function drawTable(rows: Row[]): void {
    if (!party || !view) return;
    const pars = parsOf(party);
    const waiting = stillPlaying(rows);
    const own = rows.find((r) => r.me);
    const over = !!own?.finished && !waiting.length && rows.length > 1;
    const first = rows.filter((r) => r.finished && r.place === 1);
    const won = first.length > 1 ? t('golfTie') : first[0]?.me ? t('golfYouWon') : first[0] ? t('golfWon').replace('{name}', first[0].seat.name) : t('golfRoundEnd');
    const title = over ? won : view.title();
    const short = pars.length <= HOLES_SHOWN;
    const lost = party.alone && rows.length > 1;
    top.replaceChildren(h('h2', '', title), h('p', '', view.sub()));
    grid.className = short && pars.length > 3 ? 'many' : '';
    grid.replaceChildren(h('thead', '', h('tr', '', h('th'), h('th', '', t('players')), ...(short ? pars.map((_, i) => h('th', '', String(i + 1))) : []), h('th', 't', t('golfTotal')), h('th', '', t('golfPar')))), h('tbody', '', ...rows.map((r) => row(r, pars))));
    note.textContent = lost ? t('golfOffline') : own?.finished && waiting.length ? t('golfStill').replace('{names}', nameList(waiting)) : '';
    note.style.display = note.textContent ? '' : 'none';
    again.style.display = lost ? '' : 'none';
    again.textContent = t('golfReconnect');
    main.textContent = view.main.label();
    box.style.setProperty('--w', `${460 + (short ? pars.length : 0) * 44}px`);
    modal.el.setAttribute('aria-label', title);
    if (!modal.isOpen) modal.open(main);
  }
  const close = (): void => {
    const v = view;
    view = null;
    modal.close();
    v?.main.go();
  };
  onEscape = close;
  const draw = (): void => {
    if (!party) return;
    const rows = standings(party, parsOf(party));
    drawSide(rows);
    if (view) drawTable(rows);
  };
  onLangChange(draw);

  return {
    get isOpen() {
      return modal.isOpen;
    },
    // null: se juega solo, no hay tabla.
    use(p: Party | null): void {
      party = p;
      view = null;
      modal.close();
      if (p) slot.append(chip);
      else {
        chip.remove();
        side.classList.add('off');
      }
      draw();
    },
    draw,
    show(v: TableView): void {
      view = v;
      draw();
    },
    visible(on: boolean): void {
      side.classList.toggle('off', !on || !party);
      if (sayUntil && performance.now() > sayUntil) {
        sayUntil = 0;
        side.replaceChildren(list);
      }
    },
    // Aviso corto: un amigo terminó un Hoyo.
    say(slotOf: number, text: string): void {
      const line = h('div', 'gf-chip gst-say', seatDot(slotOf), text);
      line.setAttribute('role', 'status');
      side.replaceChildren(list, line);
      sayUntil = performance.now() + 4200;
    },
  };
}
export type Table = ReturnType<typeof createTable>;
