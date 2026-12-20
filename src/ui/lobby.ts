// Pantallas de inicio, entrada por link y Sala. DOM simple; todo texto del usuario va con textContent.
import { t, MAX_BOTS } from './strings';
import { getAutoAccel, setAutoAccel, touchEnabled } from '../input/touch';
import { BOT_DIFFICULTIES } from '../sim/bot';
import type { BotDifficulty } from '../sim/bot';
import { KART_ACCENTS } from '../render/kart-model';
import {
  createRoom,
  generateRoomCode,
  inviteLink,
  isValidRoomCode,
  sanitizeName,
} from '../net/room';
import type { Room } from '../net/room';
import type { Transport } from '../net/transport';
import type { RaceMode } from '../sim/tournament';
import { decodeStart, KINDS } from '../net/protocol';
import { DEFAULT_TRACK, isTrackId, trackIds, trackLabelKey } from '../tracks';
import type { StartMsg } from '../net/protocol';

const CONNECT_TIMEOUT_MS = 20000;
const NAME_KEY = 'loop.name';

export interface BotChoice {
  count: number;
  difficulty: BotDifficulty;
}

export interface LobbyHandlers {
  onPractice(bots: BotChoice, mode: RaceMode, track: string): void;
  // La Carrera arranca. Anfitrión: `start` = null (la sesión lo arma del roster y lo difunde).
  // Invitado o Espectador: `start` es el mensaje del Anfitrión.
  // Anfitrión: `bots` = los que eligió en la Sala (los Invitados no lo usan).
  onStartRace(info: { room: Room; transport: Transport; start: StartMsg | null; bots: BotChoice; mode: RaceMode; track: string }): void;
  // Hay que cerrar la Carrera (el Anfitrión volvió a la Sala o se fue): la Sala reaparece sola.
  onLeaveRace(): void;
}

const touch = touchEnabled(); // celular: controles grandes y pantalla que se desplaza
const tapH = touch ? 'min-height:52px;' : '';
const css = {
  screen:
    'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:safe center;overflow:auto;touch-action:pan-y;' +
    `gap:${touch ? 8 : 14}px;padding:${touch ? 8 : 0}px 0;background:#14161c;color:#fff;font:16px system-ui,sans-serif;z-index:20;`,
  title: `font:bold ${touch ? 36 : 56}px system-ui,sans-serif;letter-spacing:4px;margin:0 0 ${touch ? 0 : 8}px;`,
  input:
    `padding:10px 12px;${tapH}box-sizing:border-box;font:18px system-ui;border-radius:6px;border:2px solid #444;background:#222;color:#fff;width:240px;`,
  button:
    `padding:10px 22px;${tapH}font:bold 18px system-ui;border-radius:6px;border:0;background:#e63946;color:#fff;cursor:pointer;`,
  buttonAlt:
    `padding:10px 22px;${tapH}font:bold 18px system-ui;border-radius:6px;border:2px solid #666;background:transparent;color:#fff;cursor:pointer;`,
  code: `font:bold ${touch ? 44 : 64}px monospace;letter-spacing:10px;`,
  list: 'list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;min-width:260px;',
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  style: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.style.cssText = style;
  if (text !== undefined) e.textContent = text;
  return e;
}

// Selectores de Bots (cantidad 0..max) y dificultad; escriben en `choice`.
function botPicker(choice: BotChoice, max: number): HTMLElement {
  const row = el('div', 'display:flex;align-items:center;gap:10px;');
  const select = (style: string): HTMLSelectElement => {
    const e = el('select', style);
    return e;
  };
  const style = 'padding:6px 8px;font:16px system-ui;border-radius:6px;border:2px solid #444;background:#222;color:#fff;';
  const count = select(style);
  for (let i = 0; i <= max; i++) count.append(new Option(String(i), String(i)));
  choice.count = Math.min(choice.count, max);
  count.value = String(choice.count);
  count.onchange = () => (choice.count = Number(count.value));
  const diff = select(style);
  for (const d of BOT_DIFFICULTIES) diff.append(new Option(t(d), d));
  diff.value = choice.difficulty;
  diff.onchange = () => (choice.difficulty = diff.value as BotDifficulty);
  row.append(el('span', 'opacity:0.7;', t('bots')), count, el('span', 'opacity:0.7;', t('difficulty')), diff);
  return row;
}

// Casilla de aceleración automática (solo en celular).
function autoAccelRow(): HTMLElement {
  const label = el('label', 'display:flex;align-items:center;gap:10px;min-height:44px;');
  const box = el('input', 'width:24px;height:24px;');
  box.type = 'checkbox';
  box.checked = getAutoAccel();
  box.onchange = () => setAutoAccel(box.checked);
  label.append(box, el('span', 'opacity:0.7;', t('autoAccelerate')));
  return label;
}

// Selector de modo (Carrera única / Torneo); escribe en `choice.mode`.
function modePicker(choice: { mode: RaceMode }): HTMLElement {
  const row = el('div', 'display:flex;align-items:center;gap:10px;');
  const sel = el('select', 'padding:6px 8px;font:16px system-ui;border-radius:6px;border:2px solid #444;background:#222;color:#fff;');
  sel.append(new Option(t('modeSingle'), 'single'), new Option(t('modeTournament'), 'tournament'));
  sel.value = choice.mode;
  sel.onchange = () => (choice.mode = sel.value as RaceMode);
  row.append(el('span', 'opacity:0.7;', t('mode')), sel);
  return row;
}

// Selector de Pista (Carrera única; el Torneo recorre su propia lista); escribe en `choice.track`.
function trackPicker(choice: { track: string }): HTMLElement {
  const row = el('div', 'display:flex;align-items:center;gap:10px;');
  const sel = el('select', 'padding:6px 8px;font:16px system-ui;border-radius:6px;border:2px solid #444;background:#222;color:#fff;');
  for (const id of trackIds) sel.append(new Option(t(trackLabelKey(id)), id));
  sel.value = choice.track;
  sel.onchange = () => (choice.track = sel.value);
  row.append(el('span', 'opacity:0.7;', t('track')), sel);
  return row;
}

export function showLobby(root: HTMLElement, handlers: LobbyHandlers): void {
  const screen = el('div', css.screen);
  root.appendChild(screen);
  const params = new URLSearchParams(location.search);
  const roomParam = (params.get('room') ?? '').toUpperCase();
  let room: Room | null = null;
  let timeoutId = 0;
  const bots: BotChoice = { count: 3, difficulty: 'normal' }; // práctica
  const roomBots: BotChoice = { count: 0, difficulty: 'normal' }; // Sala (Anfitrión)
  const practiceMode = { mode: 'single' as RaceMode };
  const roomMode = { mode: 'single' as RaceMode };
  const queryTrack = params.get('track');
  const practiceTrack = { track: isTrackId(queryTrack) ? queryTrack : DEFAULT_TRACK };
  const roomTrack = { track: practiceTrack.track };

  let inGame = false;
  const clear = (): void => {
    window.clearTimeout(timeoutId);
    screen.style.display = 'flex';
    screen.replaceChildren();
  };
  const leaveRoom = (): void => {
    room?.leave();
    room = null;
  };
  const goHome = (): void => {
    leaveRoom();
    history.replaceState(null, '', location.pathname);
    renderStart();
  };
  const message = (text: string): void => {
    clear();
    screen.append(el('p', 'font:bold 24px system-ui;margin:0;', text));
    const back = el('button', css.button, t('backToStart'));
    back.onclick = goHome;
    screen.append(back);
  };
  const nameInput = (): HTMLInputElement => {
    const i = el('input', css.input);
    i.maxLength = 16;
    i.placeholder = t('nameLabel');
    i.value = localStorage.getItem(NAME_KEY) ?? '';
    // El teclado virtual no debe tapar el campo.
    i.onfocus = () => window.setTimeout(() => i.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
    return i;
  };
  const readName = (i: HTMLInputElement): string => {
    const n = sanitizeName(i.value);
    localStorage.setItem(NAME_KEY, n);
    return n;
  };

  const enterRoom = async (code: string, name: string, host: boolean): Promise<void> => {
    clear();
    screen.append(el('p', 'font:bold 24px system-ui;margin:0;', t('connecting')));
    let transport;
    try {
      transport = await (await import('../net/trystero-transport')).createTrysteroTransport(code);
    } catch {
      message(t('cantReach'));
      return;
    }
    room = createRoom(transport, { code, name, host });
    const r = room;
    const tr = transport;
    const leaveGame = (): void => {
      if (!inGame) return;
      inGame = false;
      handlers.onLeaveRace();
    };
    // Invitado o Espectador: `start` puede llegar antes que el roster, entonces se guarda.
    let pending: { msg: StartMsg; from: string } | null = null;
    const enter = (msg: StartMsg): void => {
      inGame = true;
      screen.style.display = 'none';
      handlers.onStartRace({ room: r, transport: tr, start: msg, bots: roomBots, mode: msg.mode, track: msg.track });
    };
    tr.on(KINDS.start, (data, from) => {
      const msg = decodeStart(data);
      if (!msg || r.isHost || inGame) return;
      if (r.state) {
        if (from === r.state.hostId) enter(msg);
      } else {
        pending = { msg, from };
      }
    });
    r.onChange(() => {
      if (r !== room) return;
      if (r.status === 'full') return message(t('roomFull'));
      if (r.status === 'closed') {
        leaveGame();
        return message(t('hostLeft'));
      }
      if (pending && r.state) {
        const p = pending;
        pending = null;
        if (p.from === r.state.hostId && !inGame) return enter(p.msg);
      }
      if (inGame) {
        if (r.state?.phase === 'lobby') {
          leaveGame();
          renderRoom(r);
        }
        return;
      }
      renderRoom(r);
    });
    if (host) {
      renderRoom(r);
    } else {
      timeoutId = window.setTimeout(() => {
        if (r.status === 'connecting') {
          leaveRoom();
          message(t('cantReach'));
        }
      }, CONNECT_TIMEOUT_MS);
    }
    startHook = (): void => {
      if (!r.state || inGame) return;
      inGame = true;
      r.startRace();
      screen.style.display = 'none';
      handlers.onStartRace({ room: r, transport: tr, start: null, bots: roomBots, mode: roomMode.mode, track: roomTrack.track });
    };
  };
  let startHook: () => void = () => {};

  const renderRoom = (r: Room): void => {
    const st = r.state;
    if (!st) return;
    window.clearTimeout(timeoutId);
    screen.replaceChildren();
    screen.append(el('div', 'opacity:0.7;', t('roomCode')));
    screen.append(el('div', css.code, st.code));
    const copy = el('button', css.buttonAlt, t('copyInvite'));
    copy.onclick = () => {
      void navigator.clipboard?.writeText(inviteLink(location.href, st.code));
      copy.textContent = t('copied');
      window.setTimeout(() => (copy.textContent = t('copyInvite')), 1500);
    };
    screen.append(copy);
    screen.append(el('div', 'opacity:0.7;margin-top:8px;', t('players')));
    const list = el('ul', css.list);
    for (const p of st.players) {
      const li = el('li', 'display:flex;align-items:center;gap:10px;font:bold 20px system-ui;');
      const hex = p.slot >= 0 ? KART_ACCENTS[p.slot % KART_ACCENTS.length] : 0x888888;
      li.append(
        el(
          'span',
          `width:18px;height:18px;border-radius:50%;background:#${hex.toString(16).padStart(6, '0')};display:inline-block;`,
        ),
      );
      let label = p.name;
      if (p.id === st.hostId) label += ` (${t('host')})`;
      if (p.slot < 0) label += ` (${t('spectator')})`;
      li.append(el('span', '', label));
      list.append(li);
    }
    screen.append(list);
    if (r.isHost) {
      const racers = st.players.filter((p) => p.slot >= 0).length;
      screen.append(botPicker(roomBots, Math.min(MAX_BOTS, 8 - racers)));
      screen.append(modePicker(roomMode));
      screen.append(trackPicker(roomTrack));
      const go = el('button', css.button, t('startRace'));
      go.onclick = () => startHook();
      screen.append(go);
    } else {
      const wait = st.phase === 'racing' ? t('raceInProgress') : t('waitingHost');
      screen.append(el('p', 'opacity:0.7;margin:0;', wait));
    }
    const leave = el('button', css.buttonAlt, t('backToStart'));
    leave.onclick = goHome;
    screen.append(leave);
  };

  const renderStart = (): void => {
    clear();
    screen.append(el('h1', css.title, t('title')));
    const name = nameInput();
    screen.append(name);
    if (isValidRoomCode(roomParam) && location.search.includes('room=')) {
      screen.append(el('div', 'opacity:0.7;', `${t('joinTitle')} · ${roomParam}`));
      const join = el('button', css.button, t('join'));
      join.onclick = () => void enterRoom(roomParam, readName(name), false);
      screen.append(join);
      const alt = el('button', css.buttonAlt, t('backToStart'));
      alt.onclick = goHome;
      screen.append(alt);
      return;
    }
    const create = el('button', css.button, t('createRoom'));
    create.onclick = () => void enterRoom(generateRoomCode(), readName(name), true);
    const practice = el('button', css.buttonAlt, t('practice'));
    practice.onclick = () => {
      readName(name);
      screen.remove();
      handlers.onPractice({ ...bots }, practiceMode.mode, practiceTrack.track);
    };
    screen.append(create, practice, botPicker(bots, MAX_BOTS), modePicker(practiceMode), trackPicker(practiceTrack));
    if (touchEnabled()) screen.append(autoAccelRow());
  };

  renderStart();
}
