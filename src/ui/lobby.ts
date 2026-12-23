// Menús (U-01): inicio, jugar solo, entrar con código o por link, conexión y Sala. DOM simple; todo texto del
// usuario va con textContent (`h` agrega los strings como texto).
import { botName, onLangChange, t, MAX_BOTS } from './strings';
import type { StringKey } from './strings';
import { touchEnabled } from '../input/touch';
import { BOT_DIFFICULTIES } from '../sim/bot';
import type { BotDifficulty } from '../sim/bot';
import { KART_ACCENTS } from '../render/kart-model';
import {
  createRoom,
  generateRoomCode,
  inviteLink,
  isValidRoomCode,
  MAX_PLAYERS,
  NAME_MAX,
  sanitizeName,
} from '../net/room';
import type { Room } from '../net/room';
import type { Transport } from '../net/transport';
import type { RaceMode } from '../sim/tournament';
import { decodeStart, KINDS } from '../net/protocol';
import { isTrackId, tournamentTrackIds, trackIds, trackLabelKey } from '../tracks';
import type { StartMsg } from '../net/protocol';
import { readPref, writePref } from '../prefs';
import { assignCharacters, CHARACTERS, myCharacter, setMyCharacter } from '../characters';
import type { CharacterId } from '../characters';
import type { KartPreview } from '../render/kart-preview';
import { addCss, button, confirmDialog, cssColor, h, iconButton, installTheme, onBack, radio, reducedMotion, segmented, stepper } from './theme';
import type { Settings } from './settings';
import { LOBBY_CSS } from './lobby-css';
import naveImg from './img/nave-quemada.webp';
import kuroImg from './img/kuro-city.webp';
import bahiaImg from './img/bahia-coral.webp';
import islaImg from './img/isla-muestra.webp';
import testImg from './img/test-loop.webp';
import brianImg from './img/char-brian.webp';
import missturboImg from './img/char-miss-turbo.webp';
import nonaImg from './img/char-nona.webp';
import salarymanImg from './img/char-salaryman.webp';
import cangrejoImg from './img/char-cangrejo.webp';
import therianImg from './img/char-therian.webp';
import sergioImg from './img/char-sergio.webp';
import dealerImg from './img/char-dealer.webp';

const CONNECT_TIMEOUT_MS = 20000;
const NAME_KEY = 'loop.name';
const SOLO_KEY = 'loop.solo';
const ROOM_KEY = 'loop.room';
const REJOIN_KEY = 'loop.rejoin'; // sessionStorage: Sala a la que se vuelve después de recargar
const CODE_LENGTH = 6;
const TEST_TRACK = 'test-loop'; // la Pista de prueba va al final

export interface BotChoice {
  count: number;
  difficulty: BotDifficulty;
}

export interface LobbyHandlers {
  onPractice(bots: BotChoice, mode: RaceMode, track: string, name: string): void;
  // La Carrera arranca. Anfitrión: `start` = null (la sesión lo arma del roster y lo difunde).
  // Invitado o Espectador: `start` es el mensaje del Anfitrión.
  // Anfitrión: `bots` = los que eligió en la Sala (los Invitados no lo usan).
  // `leave`: salir de la Sala y volver al inicio.
  onStartRace(info: { room: Room; transport: Transport; start: StartMsg | null; bots: BotChoice; mode: RaceMode; track: string; leave: () => void }): void;
  // Hay que cerrar la Carrera (el Anfitrión volvió a la Sala o se fue): la Sala reaparece sola.
  onLeaveRace(): void;
}

// Lo que se elige para una Carrera, solo o en la Sala. Se recuerda en el navegador.
interface Setup {
  mode: RaceMode;
  track: string;
  bots: BotChoice;
}

const TRACK_IMG: Record<string, string> = { 'nave-quemada': naveImg, 'kuro-city': kuroImg, 'bahia-coral': bahiaImg, 'isla-muestra': islaImg, 'test-loop': testImg };
const CHAR_IMG: Record<CharacterId, string> = { brian: brianImg, 'miss-turbo': missturboImg, nona: nonaImg, salaryman: salarymanImg, cangrejo: cangrejoImg, therian: therianImg, sergio: sergioImg, dealer: dealerImg };
const menuTracks = [...trackIds].sort((a, b) => Number(a === TEST_TRACK) - Number(b === TEST_TRACK));
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5.5 5.5L20 6.5" fill="none" stroke="currentColor" stroke-width="4.5"/></svg>';

function loadSetup(key: string, count: number): Setup {
  const setup: Setup = { mode: 'single', track: menuTracks[0], bots: { count, difficulty: 'normal' } };
  try {
    const s = JSON.parse(readPref(key) ?? 'null') as { mode?: unknown; track?: unknown; bots?: { count?: unknown; difficulty?: unknown } } | null;
    if (s?.mode === 'tournament') setup.mode = 'tournament';
    if (isTrackId(s?.track)) setup.track = s.track;
    const n = s?.bots?.count;
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_BOTS) setup.bots.count = n;
    const d = BOT_DIFFICULTIES.find((x) => x === s?.bots?.difficulty);
    if (d) setup.bots.difficulty = d;
  } catch {
    // Guardado roto: valores de fábrica.
  }
  return setup;
}

// Las dos O del logo son una Pista en ocho.
function logo(): HTMLElement {
  const LOOP = 'M59 43C48 22 40 18 32 18a25 25 0 0 0 0 50C40 68 48 64 59 43S78 18 86 18a25 25 0 0 1 0 50C78 68 70 64 59 43z';
  const ring = (color: string, width: number, extra = ''): string => `<path d="${LOOP}" stroke="${color}" stroke-width="${width}" ${extra}/>`;
  const el = h('h1', 'logo');
  el.setAttribute('aria-label', t('title'));
  el.innerHTML =
    '<b aria-hidden="true">L</b><svg viewBox="0 0 118 86" aria-hidden="true"><g fill="none" stroke-linejoin="round" transform="skewX(-9) translate(9 0)">' +
    ring('#f5f2ec', 18) + ring('#3fd6c0', 4, 'stroke-dasharray="8 7"') +
    '</g></svg><b aria-hidden="true">P</b>';
  return el;
}

export function showLobby(root: HTMLElement, handlers: LobbyHandlers, settings: Settings): { home(): void } {
  installTheme();
  addCss(LOBBY_CSS);
  const screen = h('main', 'ui menu');
  root.appendChild(screen);
  let roomParam = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase();
  let room: Room | null = null;
  let timeoutId = 0;
  let attempt = 0; // cada intento de conexión; al cancelar, el que estaba en curso ya no cuenta
  const solo = loadSetup(SOLO_KEY, 3);
  const roomSetup = loadSetup(ROOM_KEY, 0);
  const visited = new Set<string>(); // Salas en las que ya entró esta página

  let inGame = false;
  let dropBack: (() => void) | null = null;
  let closeAsk: (() => void) | null = null;
  let closePreview: (() => void) | null = null;
  let updateRoom: (() => void) | null = null; // la Sala está en pantalla: solo se actualiza lo que cambia
  let redraw: () => void = () => {};

  interface Page {
    cls?: string;
    title?: string;
    back?: () => void; // también con Escape
    backLabel?: StringKey;
    canReload?: boolean; // Ajustes puede recargar la página
    focus?: HTMLElement;
    draw: () => void; // para volver a escribirla en otro idioma
  }
  const drop = (): void => {
    window.clearTimeout(timeoutId);
    dropBack?.();
    closeAsk?.();
    closePreview?.();
    dropBack = closeAsk = closePreview = updateRoom = null;
  };
  const page = (p: Page, ...body: HTMLElement[]): void => {
    drop();
    redraw = p.draw;
    screen.className = `ui menu ${p.cls ?? ''}`;
    screen.style.display = '';
    const scr = h('div', 'scr');
    scr.tabIndex = -1;
    if (p.title) {
      const bar = h('header', 'bar');
      if (p.back) bar.append(iconButton('back', t(p.backLabel ?? 'back'), p.back));
      bar.append(h('h1', 'ui-title', p.title));
      scr.append(bar);
    }
    scr.append(...body);
    const gear = iconButton('settings', t('settings'), () => settings.open({ canReload: p.canReload ?? true }));
    gear.classList.add('menu-gear');
    screen.replaceChildren(scr, gear);
    if (p.back) dropBack = onBack(p.back);
    // En celular, enfocar un campo abre el teclado: solo se enfoca la pantalla.
    (touchEnabled() ? scr : (p.focus ?? scr)).focus({ preventScroll: true });
  };
  const hide = (): void => {
    drop();
    settings.close();
    screen.style.display = 'none';
  };
  onLangChange(() => {
    if (screen.style.display !== 'none') redraw();
  });

  const leaveRoom = (): void => {
    attempt++;
    room?.leave();
    room = null;
  };
  const goHome = (): void => {
    leaveRoom();
    roomParam = '';
    history.replaceState(null, '', location.pathname);
    renderHome();
  };

  // ---- piezas ------------------------------------------------------------------------------------------------
  const field = (label: string, input: HTMLInputElement): HTMLElement => {
    input.classList.add('ui-input');
    // El teclado virtual no debe tapar el campo.
    if (touchEnabled()) input.addEventListener('focus', () => window.setTimeout(() => input.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300));
    return h('label', 'ui-field', h('span', 'ui-label', label), input);
  };
  const nameInput = (): HTMLInputElement => {
    const i = h('input');
    i.maxLength = NAME_MAX;
    i.autocomplete = 'off';
    i.spellcheck = false;
    i.placeholder = t('defaultName');
    i.value = readPref(NAME_KEY) ?? '';
    i.addEventListener('input', () => writePref(NAME_KEY, i.value.trim() ? sanitizeName(i.value) : ''));
    return i;
  };
  const myName = (): string => sanitizeName(readPref(NAME_KEY)?.trim() || t('defaultName'));
  const onEnter = (i: HTMLInputElement, f: () => void): void =>
    i.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.repeat) return;
      e.preventDefault(); // la pantalla nueva enfoca un botón: el mismo Enter no lo aprieta
      f();
    });
  const option = (label: string, control: HTMLElement): HTMLElement => h('div', 'opt', h('span', 'ui-label', label), control);
  const trackImg = (id: string): HTMLImageElement => {
    const img = h('img');
    img.src = TRACK_IMG[id] ?? '';
    img.alt = '';
    img.draggable = false;
    return img;
  };
  const charImg = (id: CharacterId): HTMLImageElement => {
    const img = h('img');
    img.src = CHAR_IMG[id];
    img.alt = '';
    img.draggable = false;
    return img;
  };
  // Botón con el retrato elegido: abre la pantalla de Personajes y vuelve a `back`.
  const charButton = (back: () => void, wide: boolean): HTMLButtonElement => {
    const id = myCharacter();
    const b = h('button', `char-btn${wide ? ' wide' : ''}`, charImg(id));
    b.type = 'button';
    b.append(wide ? h('span', 'who', h('small', '', t('character')), h('span', '', t(`char_${id}`))) : '', h('span', 'change', t('change')));
    b.setAttribute('aria-label', `${t('character')}: ${t(`char_${id}`)}. ${t('change')}`);
    b.addEventListener('click', () => renderCharacters(back));
    return b;
  };
  // Pista en tarjetas (en Torneo, la lista de sus Carreras), modo, Bots y dificultad. `max`: Bots que entran.
  const setupControls = (s: Setup, key: string, max: () => number, onBots: () => void): { tracks: HTMLElement; options: HTMLElement[]; drawBots(): void } => {
    const save = (): void => writePref(key, JSON.stringify(s));
    const tracks = h('div', 'col');
    const drawTracks = (): void => {
      if (s.mode === 'tournament') {
        const list = h('ol', 'races');
        tournamentTrackIds.forEach((id, i) => list.append(h('li', '', h('span', '', String(i + 1)), trackImg(id), t(trackLabelKey(id)))));
        tracks.replaceChildren(h('p', 'ui-label', t('tournamentTracks').replace('{n}', String(tournamentTrackIds.length))), list);
        return;
      }
      const cards = h('div', 'cards');
      cards.setAttribute('role', 'radiogroup');
      cards.setAttribute('aria-label', t('track'));
      for (const id of menuTracks) {
        const mark = h('span', 'mark');
        mark.innerHTML = CHECK;
        const card = h('label', `ui-card${id === s.track ? ' on' : ''}`, trackImg(id), h('span', 'name', t(trackLabelKey(id))), mark);
        card.append(radio(`track-${key}`, id === s.track, () => {
          s.track = id;
          save();
          cards.querySelectorAll('.on').forEach((c) => c.classList.remove('on'));
          card.classList.add('on');
        }));
        cards.append(card);
      }
      tracks.replaceChildren(h('p', 'ui-label', t('track')), cards);
    };
    drawTracks();
    const setCount = (n: number): void => {
      s.bots.count = n;
      save();
      onBots();
    };
    const count = stepper(t('bots'), t('fewerBots'), t('moreBots'), () => Math.min(s.bots.count, max()), setCount, max);
    const mode = segmented<RaceMode>(t('mode'), [['single', t('modeSingle')], ['tournament', t('modeTournament')]], s.mode, (m) => {
      s.mode = m;
      save();
      drawTracks();
    });
    const difficulty = segmented<BotDifficulty>(t('difficulty'), BOT_DIFFICULTIES.map((d) => [d, t(d)] as const), s.bots.difficulty, (d) => {
      s.bots.difficulty = d;
      save();
    });
    return { tracks, options: [option(t('mode'), mode), option(t('bots'), count.el), option(t('difficulty'), difficulty)], drawBots: count.draw };
  };

  // ---- Personajes --------------------------------------------------------------------------------------------
  // `accent`: color del kart en la vista previa. `onPick`: avisar a la Sala.
  const renderCharacters = (back: () => void, accent = 0, onPick: (id: CharacterId) => void = () => {}): void => {
    let preview: KartPreview | null = null;
    let closed = false;
    const view = h('div', 'kart-view');
    const name = h('h2', 'ui-title');
    const joke = h('p');
    const info = h('div', 'char-info', name, joke);
    info.setAttribute('aria-live', 'polite');
    const fallback = (): void => view.replaceChildren(charImg(myCharacter())); // sin 3D queda el retrato
    const draw = (): void => {
      const id = myCharacter();
      name.textContent = t(`char_${id}`);
      joke.textContent = t(`line_${id}`);
      if (preview) preview.show(id);
      else if (view.querySelector('img')) fallback();
    };
    const cards = h('div', 'cards chars');
    cards.setAttribute('role', 'radiogroup');
    cards.setAttribute('aria-label', t('character'));
    let first: HTMLElement | undefined;
    for (const id of CHARACTERS) {
      const on = id === myCharacter();
      const card = h('label', `ui-card${on ? ' on' : ''}`, charImg(id), h('span', 'name', t(`char_${id}`)));
      const pick = radio('character', on, () => {
        setMyCharacter(id);
        cards.querySelectorAll('.on').forEach((c) => c.classList.remove('on'));
        card.classList.add('on');
        onPick(id);
        draw();
      });
      if (on) first = pick;
      card.append(pick);
      cards.append(card);
    }
    const done = button(t('ready'), 'main', back);
    done.classList.add('go');
    page({ cls: 'pick', title: t('pickCharacter'), back, focus: first, canReload: !room, draw: () => renderCharacters(back, accent, onPick) },
      h('div', 'cols', cards, h('div', 'col show', view, info, done)));
    if (room) updateRoom = () => {}; // los cambios de la Sala no sacan de esta pantalla
    closePreview = () => {
      closed = true;
      preview?.dispose();
    };
    draw();
    void import('../render/kart-preview').then((m) => {
      if (closed) return;
      preview = m.createKartPreview(view, accent, reducedMotion(), () => {
        preview?.dispose();
        preview = null;
        fallback();
      });
      preview.show(myCharacter());
    }).catch(() => {
      if (!closed) fallback();
    });
  };

  // ---- inicio ------------------------------------------------------------------------------------------------
  const renderHome = (): void => {
    const name = nameInput();
    const play = button(t('playSolo'), 'main', renderSolo);
    onEnter(name, renderSolo);
    const box = h('div', 'home-box', logo(), h('div', 'id-row', charButton(renderHome, false), field(t('nameLabel'), name)), play,
      button(t('createRoom'), 'alt', () => void enterRoom(generateRoomCode(), true)),
      button(t('joinWithCode'), 'alt', () => renderCode('')),
    );
    page({ cls: 'home', focus: name.value ? play : name, draw: renderHome }, box);
  };

  const renderSolo = (): void => {
    const go = button(t('run'), 'main', () => {
      hide();
      handlers.onPractice({ ...solo.bots }, solo.mode, solo.track, myName());
    });
    go.classList.add('go');
    const c = setupControls(solo, SOLO_KEY, () => MAX_BOTS, () => {});
    page({ title: t('playSolo'), back: renderHome, focus: go, draw: renderSolo },
      h('div', 'cols solo', c.tracks, h('div', 'col', charButton(renderSolo, true), ...c.options, go)));
  };

  // ---- entrar ------------------------------------------------------------------------------------------------
  const renderCode = (value: string): void => {
    const input = h('input', 'code-in');
    input.value = value;
    input.autocomplete = 'off';
    input.autocapitalize = 'characters';
    input.spellcheck = false;
    const err = h('p', 'ui-err');
    err.setAttribute('role', 'alert');
    input.addEventListener('input', () => {
      err.textContent = '';
      const link = /[?&]room=([A-Za-z0-9]+)/.exec(input.value); // también se puede pegar el link entero
      input.value = (link ? link[1] : input.value.replace(/[\s-]/g, '')).toUpperCase().slice(0, CODE_LENGTH);
    });
    const go = (): void => {
      if (isValidRoomCode(input.value)) return void enterRoom(input.value, false);
      err.textContent = t('badCode');
      input.focus();
    };
    onEnter(input, go);
    page({ title: t('joinWithCode'), back: renderHome, focus: input, draw: () => renderCode(input.value) },
      h('div', 'mid', field(t('codeLabel'), input), err, h('div', 'ui-row', button(t('join'), 'main', go))));
  };
  const renderInvite = (): void => {
    const name = nameInput();
    const go = (): void => void enterRoom(roomParam, false);
    const join = button(t('join'), 'main', go);
    onEnter(name, go);
    page({ back: goHome, focus: name.value ? join : name, draw: renderInvite },
      h('div', 'mid', h('h1', 'ui-title', t('invitedTo').replace('{code}', roomParam)), h('div', 'id-row', charButton(renderInvite, false), field(t('nameLabel'), name)),
        h('div', 'ui-row', button(t('backToStart'), 'alt', goHome), join)));
  };
  const waitDots = (): HTMLElement => h('div', 'wait', h('i'), h('i'), h('i'));
  const renderConnecting = (): void => {
    const status = h('h1', 'ui-title', t('connecting'));
    status.setAttribute('role', 'status');
    const cancel = button(t('cancel'), 'alt', goHome);
    page({ back: goHome, focus: cancel, canReload: false, draw: renderConnecting }, h('div', 'mid', status, waitDots(), cancel));
  };
  const message = (key: StringKey, retry?: () => void): void => {
    const text = h('h1', 'ui-title', t(key));
    text.setAttribute('role', 'alert');
    const back = button(t('backToStart'), retry ? 'alt' : 'main', goHome);
    const again = retry && button(t('tryAgain'), 'main', retry);
    page({ back: goHome, focus: again ?? back, draw: () => message(key, retry) },
      h('div', 'mid', text, h('div', 'ui-row', back, ...(again ? [again] : []))));
  };

  const enterRoom = async (code: string, host: boolean): Promise<void> => {
    leaveRoom();
    const mine = attempt;
    const name = myName();
    const retry = (): void => void enterRoom(code, host);
    renderConnecting();
    // El transporte tarda unos 20 s en volver a aceptar la misma identidad en la misma Sala: se vuelve a entrar con
    // la página recién cargada, que trae otra.
    if (!host && visited.has(code)) {
      try {
        sessionStorage.setItem(REJOIN_KEY, code);
      } catch {
        // Sin almacenamiento: queda la pantalla de Invitación, con un toque más.
      }
      location.replace(inviteLink(location.href, code));
      return;
    }
    let transport: Transport;
    try {
      transport = await (await import('../net/trystero-transport')).createTrysteroTransport(code);
    } catch {
      if (mine === attempt) message('cantReach', retry);
      return;
    }
    if (mine !== attempt) return transport.leave(); // se canceló mientras conectaba
    room = createRoom(transport, { code, name, host, character: myCharacter() });
    const r = room;
    const tr = transport;
    const leaveGame = (): void => {
      if (!inGame) return;
      inGame = false;
      handlers.onLeaveRace();
    };
    const leave = (): void => {
      if (r !== room) return;
      leaveGame();
      goHome();
    };
    // Invitado o Espectador: `start` puede llegar antes que el roster, entonces se guarda.
    let pending: { msg: StartMsg; from: string } | null = null;
    const enter = (msg: StartMsg): void => {
      inGame = true;
      hide();
      handlers.onStartRace({ room: r, transport: tr, start: msg, bots: roomSetup.bots, mode: msg.mode, track: msg.track, leave });
    };
    tr.on(KINDS.start, (data, from) => {
      const msg = decodeStart(data);
      if (!msg || r.isHost || inGame || r !== room) return;
      if (r.state) {
        if (from === r.state.hostId) enter(msg);
      } else {
        pending = { msg, from };
      }
    });
    r.onChange(() => {
      if (r !== room) return;
      if (r.state) visited.add(code);
      if (r.status === 'full') return message('roomFull');
      if (r.status === 'closed') {
        leaveGame();
        return message('hostLeft');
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
      if (updateRoom) updateRoom();
      else renderRoom(r);
    });
    startHook = (): void => {
      if (!r.state || inGame) return;
      inGame = true;
      r.startRace();
      hide();
      handlers.onStartRace({ room: r, transport: tr, start: null, bots: { ...roomSetup.bots }, mode: roomSetup.mode, track: roomSetup.track, leave });
    };
    if (host) {
      renderRoom(r);
    } else {
      timeoutId = window.setTimeout(() => {
        if (r !== room || r.status !== 'connecting') return;
        leaveRoom();
        message('cantReach', retry);
      }, CONNECT_TIMEOUT_MS);
    }
  };
  let startHook: () => void = () => {};

  // ---- Sala --------------------------------------------------------------------------------------------------
  const renderRoom = (r: Room): void => {
    if (!r.state) return;
    const code = r.state.code;
    const maxBots = (): number => Math.min(MAX_BOTS, MAX_PLAYERS - (r.state?.players.filter((p) => p.slot >= 0).length ?? 1));
    const ask = (): void => {
      if (r.isHost && (r.state?.players.length ?? 1) < 2) return goHome();
      closeAsk = confirmDialog(root, { title: t('leaveRoomAsk'), text: r.isHost ? t('leaveRoomHost') : undefined, yes: t('leaveRoom'), no: t('stay'), onYes: goHome });
    };
    const copy = button(t('copyInvite'), 'alt', () => {
      const done = (): void => {
        copy.textContent = t('copied');
        window.setTimeout(() => (copy.textContent = t('copyInvite')), 1500);
      };
      void navigator.clipboard?.writeText(inviteLink(location.href, code)).then(done, () => {});
    });
    const list = h('ul', 'places');
    list.setAttribute('aria-label', t('players'));
    const watching = h('p');
    const left = h('div', 'col', h('div', 'codebox', h('div', '', h('p', 'ui-label', t('roomCode')), h('div', 'code', code)), copy), list, watching);
    const status = h('p', 'ui-title');
    status.setAttribute('role', 'status');

    const place = (i: number, name: string, tags: string[], cls = '', character?: CharacterId): HTMLElement => {
      const chip = h('span', 'chip', String(i + 1));
      if (cls !== 'free') chip.style.background = cssColor(KART_ACCENTS[i % KART_ACCENTS.length]);
      const li = h('li', cls, chip, ...(character ? [charImg(character)] : []), h('span', 'who', h('span', '', name), ...(tags.length ? [h('small', '', tags.join(' · '))] : [])));
      if (cls === 'me') {
        const change = h('button', 'change', t('change'));
        change.type = 'button';
        change.setAttribute('aria-label', t('pickCharacter'));
        change.addEventListener('click', () => renderCharacters(() => renderRoom(r), i, (id) => r.setCharacter(id)));
        li.append(change);
      }
      return li;
    };
    const drawList = (): void => {
      const st = r.state;
      if (!st) return;
      // El color de un kart sale de su orden en la parrilla: si alguien se va, los de atrás se corren.
      const players = st.players.filter((p) => p.slot >= 0).sort((a, b) => a.slot - b.slot);
      const bots = r.isHost ? Math.min(roomSetup.bots.count, maxBots()) : 0; // el Invitado no recibe cuántos Bots hay
      const cast = assignCharacters([...players.map((p) => p.character), ...Array<undefined>(bots).fill(undefined)]); // el mismo reparto que al largar
      const rows = players.map((p, i) => {
        const tags = [...(p.id === st.hostId ? [t('host')] : []), ...(p.id === r.selfId ? [t('you')] : [])];
        return place(i, p.name, tags, p.id === r.selfId ? 'me' : '', cast[i]);
      });
      for (let b = 0; b < bots; b++) rows.push(place(rows.length, botName(b), [t('botTag')], '', cast[rows.length]));
      while (rows.length < MAX_PLAYERS) rows.push(place(rows.length, t('emptyPlace'), [], 'free'));
      list.replaceChildren(...rows);
      const names = st.players.filter((p) => p.slot < 0).map((p) => p.name);
      watching.textContent = names.length ? t('spectators').replace('{names}', names.join(', ')) : '';
      watching.style.display = names.length ? '' : 'none';
      status.textContent = st.phase === 'racing' ? t('raceInProgress') : t('waitingHost');
    };
    let right: HTMLElement;
    let focus: HTMLElement = copy;
    let drawBots: () => void = () => {};
    if (r.isHost) {
      const c = setupControls(roomSetup, ROOM_KEY, maxBots, drawList);
      drawBots = c.drawBots;
      focus = button(t('startRace'), 'main', () => startHook());
      focus.classList.add('go');
      right = h('div', 'col', c.tracks, ...c.options, focus);
    } else {
      right = h('div', 'col ui-panel guest', status, waitDots(), h('p', '', t('hostSetsUp')));
    }
    drawList();
    page({ cls: 'in-room', title: t('room'), back: ask, backLabel: 'leaveRoom', focus, canReload: false, draw: () => renderRoom(r) }, h('div', 'cols room', left, right));
    updateRoom = () => {
      drawList();
      drawBots();
    };
  };

  let rejoin: string | null = null;
  try {
    rejoin = sessionStorage.getItem(REJOIN_KEY);
    sessionStorage.removeItem(REJOIN_KEY);
  } catch {
    // Sin almacenamiento.
  }
  if (isValidRoomCode(roomParam) && rejoin === roomParam) void enterRoom(roomParam, false);
  else if (isValidRoomCode(roomParam)) renderInvite();
  else renderHome();
  return { home: goHome };
}
