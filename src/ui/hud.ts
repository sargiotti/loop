// HUD y pantalla de resultados: DOM sobre el canvas. Solo lee el estado de la Carrera; no simula.
import { t } from './strings';
import { touchEnabled } from '../input/touch';
import { computePositions, raceConfig } from '../sim/race';
import type { Race } from '../sim/race';
import { standingOrder } from '../sim/tournament';
import type { TournamentView } from '../net/protocol';
import { ITEM_KINDS } from '../sim/items';
import type { ItemKind } from '../sim/items';

const GO_SECONDS = 0.8; // el "GO!" queda en pantalla este tiempo
const CALLOUT_SECONDS = 2.5; // aviso de vuelta

export function formatTime(sec: number): string {
  const ms = Math.floor(sec * 1000);
  const m = Math.floor(ms / 60000);
  const sPart = Math.floor((ms % 60000) / 1000);
  const mmm = ms % 1000;
  return `${m}:${String(sPart).padStart(2, '0')}.${String(mmm).padStart(3, '0')}`;
}

export interface HudView {
  race: Race;
  raceTime: number; // s de Carrera
  names: string[]; // nombre de cada Corredor (mismo índice que race.racers)
  focus: number; // índice del Corredor de este jugador
  item?: { item: ItemKind | null; roll: number }; // Ítem del Corredor (ranura arriba al centro)
  tournament?: TournamentView | null; // Torneo en curso (null/ausente: Carrera única)
  spinTime?: number; // s de Trompo restantes del Corredor (> 0: aviso rojo)
}

export interface HudActions {
  onRestart?: () => void; // sin esto, el botón de Volver a correr no aparece
  onNextRace?: () => void; // Torneo: pasar a la Carrera siguiente
  onBack?: () => void; // Volver: al menú (práctica) o a la Sala (Anfitrión)
  backToRoom?: boolean;
  waitingHost?: boolean; // Invitado: mensaje en lugar de botones
}

export function createHud(root: HTMLElement, onRestart?: () => void) {
  let actions: HudActions = { onRestart };
  const compact = touchEnabled(); // celular: HUD más chico
  const px = (n: number, c: number): string => `${compact ? c : n}px`;
  const base =
    `position:fixed;color:#fff;font:bold ${px(22, 15)} monospace;text-shadow:0 1px 3px #000;pointer-events:none;`;
  const el = (css: string): HTMLDivElement => {
    const d = document.createElement('div');
    d.style.cssText = base + css;
    root.appendChild(d);
    return d;
  };
  const topLeft = el('top:8px;left:12px;white-space:pre;line-height:1.4;');
  const topRight = el('top:8px;right:12px;text-align:right;');
  const countdown = el(`top:${compact ? 22 : 30}%;left:0;right:0;text-align:center;font-size:${px(120, 72)};`);
  const slot = el(
    `top:8px;left:50%;transform:translateX(-50%);width:${px(120, 96)};height:${px(44, 32)};line-height:${px(44, 32)};text-align:center;` +
      `border:3px solid #fff;border-radius:8px;background:rgba(0,0,0,0.45);font-size:${px(20, 14)};${compact ? 'display:none;' : ''}`,
  );
  const raceLabel = el(`top:calc(${compact ? 22 : 30}% + ${px(130, 80)});left:0;right:0;text-align:center;font-size:${px(32, 20)};`);
  const spinMsg = el(`top:36%;left:0;right:0;text-align:center;font-size:${px(56, 34)};color:#ff3b30;display:none;`);
  spinMsg.textContent = t('spunOut');
  const notice = el(`top:${px(104, 64)};left:0;right:0;text-align:center;font-size:${px(24, 16)};color:#ffd400;display:none;`);
  let noticeLeft = 0;
  const callout = el(`top:${px(64, 36)};left:0;right:0;text-align:center;font-size:${px(28, 18)};`);

  // Pantalla de resultados: panel centrado sobre el juego.
  const results = document.createElement('div');
  results.style.cssText =
    'position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,0.55);' +
    `font:${px(18, 14)} monospace;color:#fff;overflow:auto;z-index:15;`;
  root.appendChild(results);

  let seenLaps = 0;
  let calloutLeft = 0;
  let resultsShown = false;
  let rollClock = 0;

  function buildResults(race: Race, names: string[], focus: number, tour?: TournamentView | null): void {
    const racer = race.racers[focus];
    const order = tour?.gained ? tour.lastOrder.map((i) => race.racers[i]) : computePositions(race.racers);
    const pos = tour?.gained ? tour.lastOrder.indexOf(focus) + 1 : order.indexOf(racer) + 1;
    const best = Math.min(...racer.lapTimes);
    const panel = document.createElement('div');
    panel.style.cssText =
      `background:#111;border:2px solid #fff;border-radius:8px;padding:${compact ? '10px 18px' : '24px 32px'};min-width:${compact ? 260 : 320}px;max-height:94vh;overflow:auto;pointer-events:auto;white-space:pre;`;
    const final = !!tour?.done;
    const lines: string[] = [
      tour ? `${final ? t('finalStandings') : t('results')} · ${t('race')} ${tour.race}/${tour.total}` : `${t('results')}`,
      '',
      `${tour ? t('racePosition') : t('finalPosition')}: ${pos}/${race.racers.length}`,
      `${t('totalTime')}: ${racer.finished ? formatTime(racer.finishTime) : t('dnf')}`,
    ];
    if (tour?.gained) lines.push(`${t('points')}: +${tour.gained[focus]} (${tour.points[focus]} ${t('pts')})`);
    lines.push('');
    lines.forEach((text) => panel.appendChild(lineEl(text)));
    if (tour?.gained) {
      const table = standingOrder(tour.points, tour.lastOrder);
      panel.appendChild(lineEl(t('standings'), '#aaa'));
      const medal = ['#ffd400', '#c0c0c0', '#cd7f32'];
      table.forEach((idx, i) => {
        const podium = final && i < 3;
        const text = `${i + 1}. ${(names[idx] ?? `P${idx + 1}`).padEnd(16)} ${String(tour.points[idx]).padStart(3)} ${t('pts')}  (+${tour.gained![idx]})`;
        const d = lineEl(text, podium ? medal[i] : idx === focus ? '#ffd400' : '#fff');
        if (podium) d.style.fontWeight = 'bold';
        if (podium) d.style.fontSize = `${24 - i * 2}px`;
        panel.appendChild(d);
      });
      panel.appendChild(lineEl(''));
    }
    order.forEach((r, i) => {
      const idx = race.racers.indexOf(r);
      const time = r.finished ? formatTime(r.finishTime) : t('dnf');
      const text = `${i + 1}. ${(names[idx] ?? `P${idx + 1}`).padEnd(16)} ${time}`;
      panel.appendChild(lineEl(text, idx === focus ? '#ffd400' : '#fff'));
    });
    panel.appendChild(lineEl(''));
    racer.lapTimes.forEach((lt, i) => {
      const isBest = lt === best;
      const text = `${t('lap')} ${i + 1}   ${formatTime(lt)}${isBest ? `  (${t('bestLap')})` : ''}`;
      panel.appendChild(lineEl(text, isBest ? '#ffd400' : '#fff'));
    });
    const addButton = (label: string, cb: () => void): void => {
      const btn = document.createElement('button');
      btn.textContent = label;
      btn.style.cssText = `margin:${compact ? 10 : 20}px 8px 0 0;font:bold ${px(18, 15)} monospace;padding:${compact ? '14px 22px' : '8px 16px'};min-height:${compact ? 52 : 0}px;cursor:pointer;`;
      btn.addEventListener('click', cb);
      panel.appendChild(btn);
    };
    if (actions.waitingHost) {
      panel.appendChild(lineEl(''));
      panel.appendChild(lineEl(t('waitingHostResults'), '#aaa'));
    }
    if (tour) {
      if (!final && actions.onNextRace) addButton(`${t('nextRace')} (R)`, actions.onNextRace);
      if (final && actions.onRestart) addButton(`${t('playAgain')} (R)`, actions.onRestart);
      if (final && actions.onBack) addButton(t('back'), actions.onBack);
    } else {
      if (actions.onRestart) addButton(`${t('again')} (R)`, actions.onRestart);
      if (actions.onBack) addButton(t(actions.backToRoom ? 'backToRoom' : 'back'), actions.onBack);
    }
    results.replaceChildren(panel);
  }

  function lineEl(text: string, color = '#fff'): HTMLDivElement {
    const d = document.createElement('div');
    d.textContent = text;
    d.style.color = color;
    return d;
  }

  return {
    // Cambia lo que ofrece la pantalla de resultados (práctica, Anfitrión o Invitado) y la reinicia.
    configure(a: HudActions): void {
      actions = a;
      resultsShown = false;
      results.style.display = 'none';
      seenLaps = 0;
      calloutLeft = 0;
    },
    // Aviso de 3 s arriba (p. ej. un Bot toma el kart de un Jugador que se fue).
    notify(text: string): void {
      notice.textContent = text;
      noticeLeft = 3;
      notice.style.display = 'block';
    },
    update(view: HudView, dt: number): void {
      if (noticeLeft > 0) {
        noticeLeft -= dt;
        if (noticeLeft <= 0) notice.style.display = 'none';
      }
      const { race, raceTime, names, focus } = view;
      rollClock += dt;
      const it = view.item;
      if (it && it.roll > 0) slot.textContent = t(ITEM_KINDS[Math.floor(rollClock * 12) % ITEM_KINDS.length]);
      else slot.textContent = it?.item ? t(it.item) : '';
      slot.style.borderColor = it?.item ? '#ffd400' : '#fff';
      spinMsg.style.display = (view.spinTime ?? 0) > 0 ? 'block' : 'none';
      const racer = race.racers[focus];
      const laps = racer.lapTimes.length;
      const total = raceConfig.laps;

      // Vueltas nuevas: aviso con su tiempo. Un Carrera nueva reinicia el conteo.
      if (laps < seenLaps) seenLaps = 0;
      if (laps > seenLaps && race.phase === 'racing') {
        const last = racer.lapTimes[laps - 1];
        const isBest = last === Math.min(...racer.lapTimes);
        callout.textContent = `${t('lap')} ${laps}: ${formatTime(last)}${isBest ? `  ${t('bestLap')}` : ''}`;
        calloutLeft = CALLOUT_SECONDS;
      }
      seenLaps = laps;
      calloutLeft = Math.max(0, calloutLeft - dt);
      callout.style.display = calloutLeft > 0 ? 'block' : 'none';

      const bestLap = laps > 0 ? formatTime(Math.min(...racer.lapTimes)) : '--:--.---';
      const pos = computePositions(race.racers).indexOf(racer) + 1;
      topLeft.textContent =
        `${t('lap')} ${Math.min(racer.lap, total)}/${total}\n` +
        `${t('total')} ${formatTime(raceTime)}\n` +
        `${t('bestLap')} ${bestLap}`;
      topRight.textContent = `${t('position')} ${pos}/${race.racers.length}`;

      const tour = view.tournament;
      raceLabel.textContent = tour && race.phase === 'countdown' ? `${t('race')} ${tour.race}/${tour.total}` : '';
      if (race.phase === 'countdown') {
        countdown.textContent = String(Math.ceil(race.countdownLeft));
      } else if (race.phase === 'racing' && raceTime < GO_SECONDS) {
        countdown.textContent = t('go');
      } else {
        countdown.textContent = '';
      }

      if (race.phase === 'finished') {
        // En Torneo, el panel espera a que llegue la tabla (el mensaje `tournament`).
        if (!resultsShown && (!tour || tour.gained)) {
          buildResults(race, names, focus, tour);
          results.style.display = 'flex';
          resultsShown = true;
          calloutLeft = 0;
        }
      } else if (resultsShown) {
        results.style.display = 'none';
        resultsShown = false;
      }
    },
  };
}

