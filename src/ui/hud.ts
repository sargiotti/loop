// HUD de la Carrera (U-02): DOM sobre el canvas. Solo lee el estado de la Carrera; no simula. Escribe en el DOM solo
// cuando algo cambia, y abre los resultados cuando la Carrera termina.
import { createStartLight, startLightCss } from './start-light';
import { onLangChange, ordinal, t } from './strings';
import { computePositions, raceConfig } from '../sim/race';
import type { Race } from '../sim/race';
import type { Track } from '../sim/track';
import type { TournamentView } from '../net/protocol';
import { ITEM_KINDS } from '../sim/items';
import type { ItemKind } from '../sim/items';
import type { KartFrame } from '../render/scene';
import { addCss, h, installTheme, reducedMotion } from './theme';
import { createItemIcon } from './item-icons';
import { createMinimap } from './minimap';
import { createResults } from './results';
import type { ResultActions } from './results';
import { formatTime } from './format';

const GO_SECONDS = 0.8; // el "¡YA!" queda en pantalla este tiempo
const CALLOUT_SECONDS = 2.5; // aviso de vuelta
const NOTICE_SECONDS = 3;
const BAD_PING_MS = 200;
const ROLL_HZ = 12; // cambios de ícono por segundo de la ruleta

export interface HudView {
  race: Race;
  raceTime: number; // s de Carrera
  names: string[]; // nombre de cada Corredor (mismo índice que race.racers)
  focus: number; // índice del Corredor de este jugador
  spectator?: boolean; // mira: `focus` es el puntero
  item?: { item: ItemKind | null; roll: number }; // Ítem del Corredor
  tournament?: TournamentView | null; // Torneo en curso (null/ausente: Carrera única)
  spinTime?: number; // s de Trompo restantes del Corredor
  pingMs?: number | null; // Invitado: avisa si pasa de 200 ms
}

const CSS = `
.hud{position:fixed;inset:0;z-index:5;pointer-events:none;overflow:hidden;user-select:none;-webkit-user-select:none}
.hud .ol{-webkit-text-stroke:.09em rgba(14,16,18,.85);paint-order:stroke fill;text-shadow:0 2px 10px rgba(0,0,0,.45)}
.hud-left{position:absolute;top:calc(8px + var(--st));left:calc(18px + var(--sl))}
.hud-pos{display:flex;align-items:baseline;width:max-content;transform-origin:20% 60%;font:italic 800 112px/.86 var(--font);color:var(--cream);will-change:transform}
.hud-pos.ol{-webkit-text-stroke-width:.045em}
.hud-pos small{font-size:.42em;margin-left:.06em;-webkit-text-stroke-width:.08em}
.hud-pos span+small+small{color:var(--mute);font-size:.3em;margin-left:.25em}
.hud-lap{display:flex;gap:16px;margin-top:8px;font:italic 800 24px/1.1 var(--font);text-transform:uppercase;font-variant-numeric:tabular-nums}
.hud-lap b{font-weight:800}
.hud-tag{width:max-content;max-width:46vw;margin-top:7px;padding:3px 10px;border-radius:7px;background:var(--glass);font:italic 800 18px/1.15 var(--font);text-transform:uppercase}
.hud-item{position:absolute;top:calc(12px + var(--st));left:50%;width:80px;height:80px;margin-left:-40px;display:grid;place-items:center;border-radius:16px;background:var(--glass);box-shadow:inset 0 0 0 1px var(--line);transition:opacity .12s}
.hud-item.empty{opacity:.45}
.hud-item .item-icon{width:60px;height:60px}
.hud-item .key{position:absolute;right:-8px;bottom:-8px;display:none;min-width:26px;padding:3px 5px;border-radius:7px;background:var(--cream);color:var(--ink);font:600 17px/1.1 var(--font);text-align:center}
.hud-item.ready{outline:3px solid var(--accent)}
.hud-item.ready .key{display:block}
.item-icon{display:block}.item-icon svg{display:block;width:100%;height:100%}
.touch .hud-item{display:none}
.hud-calls{position:absolute;top:calc(112px + var(--st));left:0;right:0;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;text-transform:uppercase}
.hud-call{font:italic 800 34px/1 var(--font)}
.hud-call.big{font-size:58px}
.hud-sub{font:italic 800 28px/1 var(--font);font-variant-numeric:tabular-nums}
.hud-spin{font:italic 800 64px/1 var(--font);color:#ff5a45}
.hud-note{padding:4px 14px;border-radius:9px;background:var(--glass);font:600 21px/1.15 var(--font);text-transform:none}
.hud-count{position:absolute;top:calc(108px + var(--st));left:0;right:0;text-align:center;text-transform:uppercase}
.hud-count div{font:italic 800 min(20vh,160px)/.9 var(--font);color:var(--cream);will-change:transform}
.hud-count .ol{-webkit-text-stroke-width:.075em}
.hud-count p{font:italic 800 36px/1.1 var(--font)}
.hud-speed{position:absolute;bottom:calc(10px + var(--sb));left:0;right:0;text-align:center;font:italic 800 34px/1 var(--font);font-variant-numeric:tabular-nums}
.hud-speed small{font-size:.55em;color:var(--mute);margin-left:.3em}
.hud-debug{position:absolute;left:calc(14px + var(--sl));bottom:1px;font:11px/1.1 monospace;color:#fff;text-shadow:0 0 2px #000,0 0 2px #000}
.map{position:absolute;top:calc(8px + var(--st));right:calc(10px + var(--sr));width:230px;height:161px}
.map-art,.map-art svg{display:block;width:100%;height:100%;overflow:visible}
.dot{position:absolute;left:-7px;top:-7px;width:14px;height:14px;box-sizing:border-box;border:2px solid var(--ink);border-radius:50%;will-change:transform}
.dot.own{left:-12px;top:-12px;width:24px;height:24px;border:4px solid var(--cream);box-shadow:0 0 0 2px var(--ink);z-index:1}

.touch .hud-left{top:calc(4px + var(--st));left:calc(12px + var(--sl))}
.touch .hud-pos{font-size:74px}
.touch .hud-lap{gap:10px;margin-top:4px;font-size:19px}
.touch .hud-tag{font-size:14px;margin-top:4px}
.touch .hud-calls{top:calc(8px + var(--st));left:calc(150px + var(--sl));right:calc(224px + var(--sr))}
.touch .hud-call{font-size:22px}.touch .hud-call.big{font-size:32px}.touch .hud-sub{font-size:19px}.touch .hud-spin{font-size:36px}.touch .hud-note{font-size:15px;padding:3px 9px}
.hud-count.lit{top:calc(min(39vh,320px) + var(--st))}.touch .hud-count{top:4%}.touch .hud-count.lit{top:calc(52vh + var(--st))}.touch .hud-count div{font-size:25vh}.touch .hud-count p{font-size:23px}
.touch .hud-speed{bottom:calc(5px + var(--sb));font-size:21px}
.touch .map{top:calc(5px + var(--st));right:calc(114px + var(--sr));width:108px;height:75.6px}
.touch .dot{left:-5px;top:-5px;width:10px;height:10px;border-width:2px}
.touch .dot.own{left:-8px;top:-8px;width:16px;height:16px;border-width:3px;box-shadow:0 0 0 2px var(--ink)}
`;

// Escribe un texto solo si cambió.
function writer(node: HTMLElement): (text: string) => void {
  let last = node.textContent;
  return (text) => {
    if (text === last) return;
    last = text;
    node.textContent = text;
  };
}
function toggler(node: HTMLElement): (on: boolean) => void {
  let last = false;
  node.style.display = 'none';
  return (on) => {
    if (on === last) return;
    last = on;
    node.style.display = on ? '' : 'none';
  };
}

export function createHud(root: HTMLElement) {
  installTheme();
  addCss(CSS + startLightCss);
  // Se esconde con `visibility`: el minimapa necesita medirse aunque los resultados lo tapen.
  const hud = h('div', 'ui hud');
  hud.style.visibility = 'hidden';
  root.appendChild(hud);

  const posN = h('span');
  const posSuffix = h('small');
  const posTotal = h('small');
  const pos = h('div', 'hud-pos ol', posN, posSuffix, posTotal);
  const lapWord = h('span');
  const lapN = h('b');
  const clockEl = h('span');
  const watchEl = h('div', 'hud-tag');
  const pingEl = h('div', 'hud-tag');
  const left = h('div', 'hud-left', pos, h('div', 'hud-lap ol', h('span', '', lapWord, ' ', lapN), clockEl), watchEl, pingEl);
  const slot = h('div', 'hud-item empty');
  const showItem = createItemIcon(slot);
  slot.append(h('span', 'key', 'E'));
  const callEl = h('div', 'hud-call ol');
  const subEl = h('div', 'hud-sub ol');
  const spinEl = h('div', 'hud-spin ol');
  const noteEl = h('div', 'hud-note');
  noteEl.setAttribute('role', 'status');
  const countEl = h('div', 'ol');
  const countSub = h('p', 'ol');
  const count = h('div', 'hud-count', countSub, countEl);
  const light = createStartLight();
  const speedN = h('span');
  const speedUnit = h('small');
  const debugEl = h('div', 'hud-debug');
  hud.append(left, slot, h('div', 'hud-calls', spinEl, callEl, subEl, noteEl), light.el, count, h('div', 'hud-speed ol', speedN, speedUnit), debugEl);
  const map = createMinimap(hud);
  const results = createResults(root);

  const set = {
    posN: writer(posN), posSuffix: writer(posSuffix), posTotal: writer(posTotal), lapN: writer(lapN), clock: writer(clockEl), watch: writer(watchEl),
    ping: writer(pingEl), call: writer(callEl), sub: writer(subEl), note: writer(noteEl), count: writer(countEl), countSub: writer(countSub), speed: writer(speedN), debug: writer(debugEl),
  };
  const show = { watch: toggler(watchEl), ping: toggler(pingEl), call: toggler(callEl), sub: toggler(subEl), spin: toggler(spinEl), note: toggler(noteEl), count: toggler(count) };
  const label = (): void => {
    lapWord.textContent = t('lap');
    spinEl.textContent = t('spunOut');
    speedUnit.textContent = t('kmh');
    lastPos = 0; // el sufijo depende del idioma
  };

  let actions: ResultActions | null = null;
  let mapTrack: Track | null = null;
  let lastPos = 0;
  let lastFocus = -1;
  let seenLaps = 0;
  let calloutLeft = 0;
  let noticeLeft = 0;
  let lastCount = '';
  let lastPhase = '';
  let resultsShown = false;
  let ready = false; // Ítem listo para usar
  let empty = true;
  let bigCall = false;
  let rollClock = 0;
  label();
  onLangChange(label);

  // Golpe corto. `animate` no obliga a recalcular la página como sacar y poner una clase.
  const punch = (el: HTMLElement, from: string): void => {
    if (!reducedMotion()) el.animate([{ transform: from }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,1.6,.5,1)' });
  };
  const reset = (): void => {
    seenLaps = 0;
    calloutLeft = 0;
    noticeLeft = 0;
    lastPos = 0;
    lastPhase = '';
  };
  const setBig = (on: boolean): void => {
    if (on !== bigCall) callEl.classList.toggle('big', (bigCall = on));
  };

  return {
    // Lo que ofrecen los resultados (práctica, Anfitrión o Invitado); empieza de cero.
    configure(a: ResultActions): void {
      actions = a;
      this.hide();
      reset();
    },
    show(): void {
      hud.style.visibility = '';
    },
    hide(): void {
      results.hide();
      resultsShown = false;
      hud.style.visibility = 'hidden';
    },
    // Aviso corto (p. ej. un Bot toma el kart de un Jugador que se fue).
    notify(text: string): void {
      set.note(text);
      noticeLeft = NOTICE_SECONDS;
    },
    // Una vez por frame. `debug`: línea de medición (DEV o `?perf`), vacía si no se pide.
    update(view: HudView, dt: number, frames: readonly KartFrame[], track: Track, debug: string, trackId: string): void {
      const { race, raceTime, names, focus } = view;
      const spectator = !!view.spectator;
      const racer = race.racers[focus];
      const racing = race.phase === 'racing';
      if (track !== mapTrack) {
        mapTrack = track;
        map.setTrack(track);
      }
      map.update(frames, focus);
      if (race.phase === 'countdown' && lastPhase !== 'countdown') reset();
      lastPhase = race.phase;

      // Posición. En la parrilla se muestra sin golpes: todavía no se corre.
      const place = computePositions(race.racers).indexOf(racer) + 1;
      if (place !== lastPos) {
        const [n, suffix] = ordinal(place);
        set.posN(n);
        set.posSuffix(suffix);
        if (racing && lastPos > 0 && lastFocus === focus) punch(pos, place < lastPos ? 'scale(1.45)' : 'translateY(16px) scale(.8)');
        lastPos = place;
      }
      lastFocus = focus;
      set.posTotal(`/${race.racers.length}`);
      const total = raceConfig.laps;
      set.lapN(`${Math.min(racer.lap, total)}/${total}`);
      set.clock(formatTime(racer.finished ? racer.finishTime : raceTime, 1));
      set.speed(String(Math.round(Math.abs(frames[focus].speed) * 3.6)));
      set.debug(debug);
      show.watch(spectator);
      if (spectator) set.watch(`${t('spectating')}: ${names[focus] ?? ''}`);
      const ping = view.pingMs ?? 0;
      show.ping(ping > BAD_PING_MS);
      if (ping > BAD_PING_MS) set.ping(t('slowNet').replace('{ms}', String(ping)));

      // Ítem y ruleta.
      rollClock += dt;
      const it = view.item;
      const rolling = !!it && it.roll > 0;
      const kind = rolling ? ITEM_KINDS[Math.floor(rollClock * ROLL_HZ) % ITEM_KINDS.length] : (it?.item ?? null);
      showItem(kind);
      if (empty !== (kind === null)) {
        empty = !empty;
        slot.classList.toggle('empty', empty);
      }
      if (ready !== (!!it?.item && !rolling)) {
        ready = !ready;
        slot.classList.toggle('ready', ready);
      }

      // Avisos: vuelta nueva, última vuelta, meta, Trompo.
      const laps = racer.lapTimes.length;
      if (laps < seenLaps) seenLaps = 0;
      if (laps > seenLaps && racing && !racer.finished && !spectator) {
        const time = racer.lapTimes[laps - 1];
        const best = laps > 1 && time === Math.min(...racer.lapTimes);
        const last = laps === total - 1;
        const lapText = `${t('lap')} ${laps}  ${formatTime(time)}${best ? ` · ${t('bestLap')}` : ''}`;
        setBig(last);
        set.call(last ? t('lastLap') : lapText);
        set.sub(last ? lapText : '');
        calloutLeft = CALLOUT_SECONDS;
        punch(callEl, 'scale(1.5)');
      }
      seenLaps = laps;
      const done = racing && racer.finished && !spectator;
      if (done) {
        setBig(true);
        set.call(t('finishLine'));
        set.sub(t('waitingRest'));
      }
      calloutLeft = Math.max(0, calloutLeft - dt);
      const calling = done || (racing && calloutLeft > 0);
      show.call(calling);
      show.sub(calling && bigCall);
      show.spin(racing && (view.spinTime ?? 0) > 0);
      noticeLeft = Math.max(0, noticeLeft - dt);
      show.note(noticeLeft > 0);

      // Largada.
      const go = racing && raceTime < GO_SECONDS;
      const lit = light.update(trackId, race.phase, race.countdownLeft, raceTime, dt); // con semáforo no hacen falta los números
      count.classList.toggle('lit', lit);
      const text = race.phase === 'countdown' ? lit ? '' : String(Math.max(1, Math.ceil(race.countdownLeft))) : go ? t('go') : '';
      if (text !== lastCount) {
        lastCount = text;
        set.count(text);
        if (text) {
          countEl.classList.toggle('go', go);
          punch(countEl, 'scale(1.6)');
        }
      }
      const tour = view.tournament ?? null;
      const subText = tour && race.phase === 'countdown' ? `${t('race')} ${tour.race}/${tour.total}` : '';
      set.countSub(subText);
      show.count(text !== '' || subText !== '');

      if (race.phase === 'finished') {
        // En Torneo, los resultados esperan a que llegue la tabla (el mensaje `tournament`).
        if (!resultsShown && actions && (!tour || tour.gained)) {
          resultsShown = true;
          hud.style.visibility = 'hidden';
          results.show({ race, names, focus, spectator, tour }, actions);
        }
      } else if (resultsShown) {
        resultsShown = false;
        results.hide();
        hud.style.visibility = '';
      }
    },
  };
}
