// Resultados (U-02): posición propia, tabla y, en Torneo, Puntos y podio. Los nombres vienen de la red: `h` los pone como texto.
import { onLangChange, ordinal, t } from './strings';
import type { StringKey } from './strings';
import { computePositions } from '../sim/race';
import type { Race } from '../sim/race';
import { standingOrder } from '../sim/tournament';
import type { TournamentView } from '../net/protocol';
import { KART_ACCENTS } from '../render/kart-model';
import { addCss, button, confirmDialog, createModal, cssColor, h } from './theme';
import { formatTime } from './format';

const GUARD_MS = 400; // los pulgares seguían en los controles: un toque recién aparecida la pantalla no cuenta

export interface ResultActions {
  onNext?: () => void; // siguiente Carrera, volver a correr o Torneo nuevo; sin esto, el Invitado espera al Anfitrión
  onExit: () => void;
  exitKey: StringKey;
  askExit?: boolean; // preguntar si deja un Torneo por la mitad (Anfitrión)
}
export interface ResultData {
  race: Race;
  names: string[];
  focus: number;
  spectator: boolean;
  tour: TournamentView | null;
}

const CSS = `
.res-box{display:grid;grid-template-columns:minmax(0,.72fr) minmax(0,1fr);gap:clamp(12px,3vw,40px);align-items:center;width:min(1060px,calc(100vw - 20px - var(--sl) - var(--sr)));max-height:calc(100dvh - 12px);padding:clamp(8px,3.4vh,30px) clamp(12px,2.6vw,36px);overflow:auto;overscroll-behavior:contain;touch-action:pan-y}
.res-own{display:flex;flex-direction:column;gap:clamp(5px,1.8vh,16px);min-width:0}
.res-pos{display:flex;align-items:baseline;gap:.12em;font:italic 800 clamp(76px,25vh,190px)/.8 var(--font);color:var(--orange);-webkit-text-stroke:.08em var(--ink);paint-order:stroke fill;text-shadow:.03em .04em 0 var(--ink)}
.res-pos small{font-size:.42em;color:var(--cream)}
.res-pos span{align-self:flex-end;font-size:.22em;color:var(--cream);-webkit-text-stroke-width:.14em}
.res-info{font-size:clamp(17px,3.2vh,26px)}
.res-info b{font:italic 800 1.2em/1 var(--font);color:var(--amber)}
.res .ui-row{gap:8px 14px}
.res-wait{color:var(--amber);font:italic 800 clamp(17px,3.2vh,24px)/1.1 var(--font)}
.res table{width:100%;border-collapse:separate;border-spacing:0 clamp(2px,.7vh,6px);font-size:clamp(15px,3vh,22px);line-height:1.05;font-variant-numeric:tabular-nums}
.res th{padding:0 5px;text-align:right;font:italic 800 .78em/1 var(--font);color:var(--amber);text-transform:uppercase;letter-spacing:.03em}
.res td{height:clamp(23px,5.6vh,42px);padding:0 5px;text-align:right;white-space:nowrap;background:rgba(20,17,15,.55)}
.res th:nth-child(2),.res td:nth-child(2){text-align:left}
.res td:first-child{width:1.9em;text-align:center;color:var(--ink);font:italic 800 1.05em/1 var(--font)}
.res td:nth-child(2){width:99%;max-width:0;overflow:hidden;text-overflow:ellipsis;padding-left:9px}
.res .own td:not(:first-child){background:var(--cream);color:var(--ink);font-weight:800;font-style:italic}
.res .sum{font:italic 800 1.1em/1 var(--font)}
.podium{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));align-items:end;gap:6px;max-width:440px}
.podium div{min-width:0;text-align:center;line-height:1}
.podium p{overflow:hidden;text-overflow:ellipsis;font-size:clamp(14px,2.7vh,20px);margin-bottom:5px!important;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.podium b{display:grid;place-items:center;border:3px solid var(--ink);outline:2px solid var(--cream);color:var(--ink);font:italic 800 clamp(24px,6vh,48px)/1 var(--font)}
.podium .p1 b{height:clamp(52px,17vh,130px);font-size:clamp(34px,9vh,72px)}.podium .p2 b{height:clamp(38px,12vh,94px)}.podium .p3 b{height:clamp(30px,8.6vh,66px)}
.res.final .res-pos{font-size:clamp(54px,13vh,100px)}
@media(max-height:480px){.res .ui-btn{padding:4px 12px;font-size:19px;min-height:44px}.res .ui-title{font-size:24px}}
@media(max-width:700px) and (orientation:landscape){.res-box{grid-template-columns:minmax(0,.5fr) minmax(0,1fr);gap:12px;padding-left:12px;padding-right:12px}
  .res .ui-btn{font-size:17px;padding:4px 6px}.res table{font-size:15px;letter-spacing:0}.res td,.res th{padding:0 3px}.res td:nth-child(2){padding-left:6px}.res.final .res-info{display:none}.podium p{font-size:12px;letter-spacing:0}}
@media(orientation:portrait) and (max-width:700px){.res-box{grid-template-columns:minmax(0,1fr)}}
`;

export function createResults(root: HTMLElement) {
  addCss(CSS);
  const modal = createModal(root, 'res', null);
  let last: { data: ResultData; actions: ResultActions } | null = null;
  let shownAt = 0;
  let closeAsk: (() => void) | null = null;

  function build({ race, names, focus, spectator, tour }: ResultData, actions: ResultActions): HTMLElement | null {
    const final = !!tour?.done;
    const arrival = tour?.gained ? tour.lastOrder : computePositions(race.racers).map((r) => race.racers.indexOf(r));
    const order = final && tour ? standingOrder(tour.points, tour.lastOrder) : arrival;
    const nameOf = (i: number): string => names[i] ?? `P${i + 1}`;
    const color = (i: number): string => cssColor(KART_ACCENTS[i % KART_ACCENTS.length]);
    const bestOf = (i: number): string => (race.racers[i].lapTimes.length ? formatTime(Math.min(...race.racers[i].lapTimes)) : '-');
    const timeOf = (i: number): string => (race.racers[i].finished ? formatTime(race.racers[i].finishTime) : t('dnf'));

    const title = final ? t('finalStandings') : tour ? `${t('race')} ${tour.race}/${tour.total}` : t('results');
    const own = h('div', 'res-own', h('h2', 'ui-title', title));
    if (!spectator) {
      const [n, suffix] = ordinal(order.indexOf(focus) + 1);
      own.append(h('p', 'res-pos', n, h('small', '', suffix), h('span', '', t('ofRacers').replace('{n}', String(order.length)))));
      const info = h('p', 'res-info');
      if (tour?.gained) info.append(h('b', '', `+${tour.gained[focus]}`), ` ${t('points')} · ${t('total')} `, h('b', '', String(tour.points[focus])));
      else info.append(`${t('time')} `, h('b', '', timeOf(focus)));
      own.append(info);
    }
    if (final) {
      const podium = h('div', 'podium');
      for (const place of [1, 0, 2]) {
        const i = order[place];
        if (i === undefined) continue;
        const step = h('b', '', String(place + 1));
        step.style.background = color(i);
        podium.append(h('div', `p${place + 1}`, h('p', '', nameOf(i)), step));
      }
      own.append(podium);
    }

    const guarded = (f: () => void) => (): void => {
      if (performance.now() - shownAt >= GUARD_MS) f();
    };
    const row = h('div', 'ui-row');
    let primary: HTMLElement | null = null;
    if (actions.onNext) {
      const next = button(t(!tour ? 'again' : final ? 'playAgain' : 'nextRace'), 'main', guarded(actions.onNext));
      next.append(h('span', 'key', 'R'));
      row.append((primary = next));
    } else {
      own.append(h('p', 'res-wait', t('waitingHostResults')));
    }
    const exit = (): void => {
      if (!actions.askExit || !tour || final) return actions.onExit();
      closeAsk = confirmDialog(root, { title: t('endTourAsk'), text: t('endRaceText'), yes: t(actions.exitKey), no: t('stay'), onYes: actions.onExit });
    };
    row.append(button(t(actions.exitKey), 'alt', guarded(exit)));
    own.append(row);

    const head = ['', t('racer'), t('time'), t('bestShort'), ...(tour?.gained ? [t('points'), t('total')] : [])];
    const body = h('tbody');
    order.forEach((i, pos) => {
      const place = h('td', '', String(pos + 1));
      place.style.background = color(i);
      const tr = h('tr', i === focus && !spectator ? 'own' : '', place, h('td', '', nameOf(i)), h('td', '', timeOf(i)), h('td', '', bestOf(i)));
      if (tour?.gained) tr.append(h('td', '', `+${tour.gained[i]}`), h('td', 'sum', String(tour.points[i])));
      body.append(tr);
    });
    const table = h('table', '', h('thead', '', h('tr', '', ...head.map((x) => h('th', '', x)))), body);
    modal.el.className = `ui res${final ? ' final' : ''}`;
    modal.el.setAttribute('aria-label', title);
    modal.el.replaceChildren(h('div', 'ui-panel res-box', own, table));
    return primary;
  }

  onLangChange(() => {
    if (last) build(last.data, last.actions);
  });

  return {
    show(data: ResultData, actions: ResultActions): void {
      last = { data, actions };
      const primary = build(data, actions);
      shownAt = performance.now();
      modal.open(primary);
    },
    hide(): void {
      if (!last) return;
      last = null;
      closeAsk?.();
      closeAsk = null;
      modal.close();
    },
  };
}
