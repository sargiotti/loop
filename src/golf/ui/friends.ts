// Golf con amigos (G-11): nombre, crear o entrar a una Sala, y la Sala. Los nombres que llegan de la red entran siempre como texto.
import { onLangChange, t } from '../../ui/strings';
import type { StringKey } from '../../ui/strings';
import { addCss, createModal, h, onBack, radio, segmented } from '../../ui/theme';
import { generateRoomCode, isValidRoomCode, NAME_MAX, sanitizeName } from '../../net/room';
import { readPref, writePref } from '../../prefs';
import { COURSES, LENGTHS, parOf, pickCourse, pickedCourse, PLAYABLE } from '../courses';
import type { Course } from '../courses';
import { createParty, MAX_PARTY, standings } from '../net/party';
import type { Party, Row, Saved } from '../net/party';
import { gfButton, gfRound, golfStyle, seatDot } from './style';
import { toPar } from './text';

const NAME_KEY = 'loop.name'; // el mismo nombre que en los karts
const LENGTH_KEY = 'loop.golf.length';
const SAVE_KEY = 'loop.golf.party'; // sessionStorage: a qué Sala se vuelve al recargar, y por dónde iba la Ronda
const TIMEOUT = 20000;

// Usa el fondo y la barra de arriba del Club (`gc`).
const CSS = `
.gq .gf-panel{box-shadow:var(--sh)}
.gq-in{position:absolute;inset:calc(var(--t) + 58px) var(--r) var(--b) var(--l);display:flex;overflow:auto;overscroll-behavior:contain;touch-action:pan-y}
.gq-box{margin:auto;display:flex;flex-direction:column;gap:14px;width:min(440px,100%);padding:clamp(16px,4vmin,30px)}
.gq-box .gf-btn{width:100%}.gq-box p{color:var(--soft);text-align:center}.gq-box h2{text-align:center}
.gq-box label span{display:block;margin-bottom:4px;color:var(--soft);font-size:16px}
.gq input.txt{display:block;width:100%;height:52px;padding:0 16px;border:0;border-radius:10px;background:#f3f6fa;box-shadow:inset 0 0 0 2px var(--edge);color:var(--plum);font:700 21px var(--gf)}
.gq input.txt:focus{outline:3px solid var(--blue);outline-offset:0}.gq input.txt::placeholder{color:#8b7c92}
.gq-code{display:flex;gap:10px}.gq-code label{flex:1;min-width:0}.gq-code .gf-btn{width:auto;align-self:flex-end;min-height:52px}
.gq input.code{text-transform:uppercase;letter-spacing:.1em}.gq input.code::placeholder{letter-spacing:0;text-transform:none}
.gq-err{padding:7px 12px;border-radius:9px;background:#ffe3d9;color:var(--plum)!important}.gq-err:empty{display:none}
.gq-dots{display:flex;justify-content:center;gap:9px}.gq-dots i{width:13px;height:13px;border-radius:50%;background:var(--blue);animation:gqdot 1.1s infinite ease-in-out}.gq-dots i:nth-child(2){animation-delay:.15s}.gq-dots i:nth-child(3){animation-delay:.3s}
@keyframes gqdot{0%,60%,100%{transform:none;opacity:.45}30%{transform:translateY(-7px);opacity:1}}
.gq-room{margin:auto;display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:clamp(12px,2vw,22px);width:min(920px,100%);align-items:stretch}
.gq-room>div{display:flex;flex-direction:column;gap:clamp(10px,2.2vh,18px);padding:clamp(12px,3vmin,24px)}
.gq-seats{flex:1;display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:1fr;gap:8px;margin:0;padding:0;list-style:none}
.gq-seats li{display:flex;align-items:center;gap:11px;min-width:0;min-height:56px;padding:6px 14px;border-radius:10px;background:#f3f6fa}
.gq-seats li.me{background:#fff4d3}.gq-seats li.free{background:none;box-shadow:inset 0 0 0 2px var(--edge);color:#9a8ca2;font-size:16px}.gq-seats li.gone{opacity:.55}
.gq-seats .gf-dot{width:18px;height:18px}
.gq-seats div{min-width:0;line-height:1.15}.gq-seats b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800;font-size:19px}.gq-seats small{font-size:15px}
.gq-num{display:flex;flex-direction:column;align-items:center;gap:2px;text-align:center}.gq-num span{color:var(--soft);font-size:16px}
.gq-num b{font:800 clamp(34px,7vmin,48px)/1 var(--gf);letter-spacing:.06em;user-select:all;-webkit-user-select:all}
.gq-side .gf-btn{width:100%}.gq-side .ui-seg{width:100%}.gq-side .end{margin-top:auto;display:flex;flex-direction:column;gap:10px}
.gq-side .how{display:flex;flex-direction:column;gap:6px}.gq-side p{color:var(--soft);text-align:center;font-size:17px}
.gq-pick{display:grid;grid-template-columns:1fr 1fr;gap:8px}.gq-pick label{display:block;cursor:pointer}.gq-pick input{position:absolute;opacity:0;pointer-events:none}
.gq-pick span{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:44px;height:100%;padding:4px 4px 6px;border-radius:10px;background:var(--back);box-shadow:inset 0 0 0 2px var(--edge);color:var(--soft);font:800 15px/1.1 var(--gf);text-align:center}
.gq-pick img{width:100%;height:58px;border-radius:7px;object-fit:cover;object-position:50% 72%}
.gq-pick input:checked+span{box-shadow:inset 0 0 0 3px #ffc23d;color:var(--plum)}.gq-pick input:focus-visible+span{outline:3px solid var(--blue);outline-offset:2px}
.gask .gf-panel{display:flex;flex-direction:column;gap:14px;width:min(420px,calc(100vw - 24px));padding:clamp(16px,4vmin,28px);text-align:center}
.gask p{color:var(--soft)}
@media(max-height:480px){.gq-pick img,.gq-side .how>span,.gq-side .how:not([style*=none])+.end>p{display:none}.gq-in{top:calc(var(--t) + 48px)}.gq-box{gap:9px;padding:12px 20px;width:min(560px,100%)}.gq-seats li{min-height:42px;padding:3px 11px}.gq-seats b{font-size:17px}.gq-seats small{font-size:13px}.gq .gf-btn{min-height:44px}.gq input.txt{height:46px}.gq-room>div{padding:10px 14px;gap:8px}}
@media(max-width:700px) and (orientation:portrait){
  .gq .gc-bar h1{text-align:left}
  .gq-room{grid-template-columns:minmax(0,1fr);margin:0 auto auto;gap:10px}.gq-room>div{padding:12px;gap:10px}.gq-side{order:-1}
  .gq-seats li{min-height:48px;padding:4px 10px;gap:9px}.gq-seats b{font-size:17px}.gq-seats small{font-size:14px}
}
@media(prefers-reduced-motion:reduce){.gq-dots i{animation:none}}
`;

export interface FriendsActions {
  play(party: Party): void; // hay Ronda y le falta jugar: entrar, o seguir donde estaba
  change(party: Party): void; // algo cambió en la Sala: avance de los demás, conexiones
  shot: Parameters<Party['onShot']>[0];
  leave(): void; // de vuelta al Club
}

const load = (): Saved | null => {
  try {
    return JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? 'null') as Saved | null;
  } catch {
    return null;
  }
};
const store = (s: Saved): void => {
  try {
    sessionStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch {
    // Sin almacenamiento: al recargar se recupera el lugar por el nombre.
  }
};
export const linkedRoom = (): string | null => {
  const code = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase();
  return isValidRoomCode(code) ? code : null;
};
const roomLink = (code: string): string => `${location.origin}${location.pathname}?golf&room=${code}`;
export const courseOf = (p: Party): Course => COURSES.find((c) => c.id === p.round?.course) ?? COURSES[0];
const nextCourse = (p: Party): Course => PLAYABLE.find((c) => c.id === p.course) ?? COURSES[0]; // la que eligió el Anfitrión para la próxima
export const parsOf = (p: Party): number[] => courseOf(p).holes.slice(0, p.round?.length ?? p.length).map((d) => d.par);
export const nameList = (rows: readonly Row[]): string => rows.map((r) => r.seat.name).join(', ');
export const stillPlaying = (rows: readonly Row[]): Row[] => rows.filter((r) => !r.me && r.online && r.progress && !r.finished);

export function createFriends(root: HTMLElement, actions: FriendsActions) {
  golfStyle();
  addCss(CSS);
  const el = h('main', 'gf gc off');
  el.tabIndex = -1;
  root.append(el);
  const askModal = createModal(root, 'gf gf-modal gask', () => askModal.close());
  const lengths = LENGTHS;

  let party: Party | null = null;
  let entered = 0; // la Ronda en la que ya entró
  let attempt = 0; // cada intento de conexión: al cancelar, el que estaba en curso ya no cuenta
  let timer = 0;
  let draw: (() => void) | null = null;
  let update: (() => void) | null = null; // la Sala está a la vista: se redibuja sola
  let dropBack: (() => void) | null = null;
  const visited = new Set<string>();

  const page = (title: string, back: () => void, redraw: () => void, body: HTMLElement, focus?: HTMLElement): void => {
    window.clearTimeout(timer);
    dropBack?.();
    dropBack = onBack(back);
    draw = redraw;
    update = null;
    el.className = 'gf gc pick gq';
    el.replaceChildren(h('header', 'gc-bar', gfRound('back', t('back'), back), h('h1', '', title)), h('div', 'gq-in', body));
    // En celular, enfocar un campo abre el teclado.
    (document.documentElement.classList.contains('touch') || !focus ? el : focus).focus({ preventScroll: true });
  };
  const hide = (): void => {
    window.clearTimeout(timer);
    dropBack?.();
    dropBack = draw = update = null;
    askModal.close();
    el.className = 'gf gc off';
  };
  onLangChange(() => draw?.());

  function ask(title: string, text: string, yes: string, go: () => void): void {
    const no = gfButton(t('stay'), 'flat', () => askModal.close());
    askModal.el.setAttribute('aria-label', title);
    askModal.el.replaceChildren(h('div', 'gf-panel', h('h2', '', title), h('p', '', text), gfButton(yes, 'sun', () => {
      askModal.close();
      go();
    }), no));
    askModal.open(no);
  }

  // ---- nombre y código ---------------------------------------------------------------------------------------
  const typed = (): string => readPref(NAME_KEY)?.trim() ?? '';
  const nameField = (enter: () => void): HTMLElement => {
    const i = h('input', 'txt');
    Object.assign(i, { maxLength: NAME_MAX, autocomplete: 'off', spellcheck: false, placeholder: t('golfPlayer'), value: typed() });
    i.addEventListener('input', () => writePref(NAME_KEY, i.value.trim() ? sanitizeName(i.value) : ''));
    onEnter(i, enter);
    return h('label', '', h('span', '', t('nameLabel')), i);
  };
  const onEnter = (i: HTMLInputElement, go: () => void): void =>
    i.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.repeat) return;
      e.preventDefault();
      go();
    });

  function home(): void {
    const code = h('input', 'txt code');
    Object.assign(code, { autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, placeholder: 'ABC234' });
    code.setAttribute('aria-label', t('codeLabel'));
    const err = h('p', 'gq-err');
    err.setAttribute('role', 'alert');
    code.addEventListener('input', () => {
      err.textContent = '';
      const link = /[?&]room=([A-Za-z0-9]+)/.exec(code.value); // también se puede pegar el link entero
      code.value = (link ? link[1] : code.value.replace(/[\s-]/g, '')).toUpperCase().slice(0, 6);
    });
    const join = (): void => {
      if (isValidRoomCode(code.value)) return void enter(code.value, false);
      err.textContent = t('badCode');
      code.focus();
    };
    onEnter(code, join);
    const create = gfButton(t('createRoom'), 'sun', () => void enter(generateRoomCode(), true), 'friends');
    page(t('golfFriends'), leave, home,
      h('div', 'gf-panel gq-box', h('p', '', t('golfFriendsSub')), nameField(() => create.click()), create, h('div', 'gq-code', h('label', '', h('span', '', t('joinWithCode')), code), gfButton(t('join'), 'flat', join)), err), create);
  }
  function invite(code: string): void {
    const join = gfButton(t('join'), 'sun', () => void enter(code, false), 'friends');
    page(t('golfFriends'), leave, () => invite(code), h('div', 'gf-panel gq-box', h('h2', '', t('invitedTo').replace('{code}', code)), h('p', '', t('golfFriendsSub')), nameField(() => join.click()), join), join);
  }
  function connecting(): void {
    const status = h('h2', '', t('connecting'));
    status.setAttribute('role', 'status');
    page(t('golfFriends'), quit, connecting, h('div', 'gf-panel gq-box', status, h('div', 'gq-dots', h('i'), h('i'), h('i')), gfButton(t('cancel'), 'flat', quit)));
  }
  function message(key: StringKey, retry: (() => void) | null): void {
    const text = h('h2', '', t(key));
    text.setAttribute('role', 'alert');
    page(t('golfFriends'), quit, () => message(key, retry), h('div', 'gf-panel gq-box', text, ...(retry ? [gfButton(t('tryAgain'), 'sun', retry)] : []), gfButton(t('back'), 'flat', quit)));
  }

  // ---- entrar y salir ----------------------------------------------------------------------------------------
  const url = (code: string | null): void => history.replaceState(null, '', code ? `?golf&room=${code}` : '?golf');
  const drop = (): void => {
    attempt++;
    party?.leave();
    party = null;
    entered = 0;
  };
  function quit(): void {
    drop();
    url(null);
    home();
  }
  function leave(): void {
    drop();
    url(null);
    hide();
    actions.leave();
  }

  async function enter(code: string, host: boolean): Promise<void> {
    drop();
    const mine = attempt;
    connecting();
    // El transporte tarda en volver a aceptar la misma identidad en la misma Sala: se vuelve con la página recién cargada, que trae otra.
    if (visited.has(code)) return location.replace(roomLink(code));
    const retry = (): void => void enter(code, host);
    let net;
    try {
      net = await (await import('../../net/trystero-transport')).createTrysteroTransport(`golf-${code}`); // aparte de las Salas de karts
    } catch {
      if (mine === attempt) message('cantReach', retry);
      return;
    }
    if (mine !== attempt) return net.leave(); // se canceló mientras conectaba
    const saved = load();
    const want = Number(readPref(LENGTH_KEY));
    const p = createParty(net, {
      code, host, name: typed() || t('golfPlayer'), anon: !typed(), saved, save: store,
      length: lengths.find((n) => n === want) ?? lengths[0], course: pickedCourse().id,
    });
    party = p;
    url(code);
    p.onShot(actions.shot);
    const sync = (): void => {
      if (p !== party) return;
      if (p.status === 'full') return message('golfFull', retry);
      if (p.status === 'connecting') return;
      visited.add(code);
      if (p.round && p.round.id !== entered) {
        entered = p.round.id;
        // Al volver con la Ronda terminada se queda en la Sala.
        if ((p.me && p.progress(p.me)?.done.length) !== p.round.length) {
          hide();
          return actions.play(p);
        }
      }
      if (update) update();
      else if (draw) room();
      actions.change(p);
    };
    p.onChange(sync);
    sync();
    if (p.status === 'connecting') {
      timer = window.setTimeout(() => {
        if (p !== party || p.status !== 'connecting') return;
        drop();
        message('cantReach', retry);
      }, TIMEOUT);
    }
  }

  // ---- la Sala -----------------------------------------------------------------------------------------------
  function room(): void {
    const p = party;
    if (!p) return home();
    const list = h('ul', 'gq-seats');
    list.setAttribute('aria-label', t('players'));
    const end = h('div', 'end');
    const how = h('div', 'how');
    const touch = document.documentElement.classList.contains('touch');
    const share = gfButton(t(touch ? 'golfShare' : 'copyInvite'), '', () => {
      const link = roomLink(p.code);
      const copy = (): void => void navigator.clipboard?.writeText(link).then(() => {
        share.lastChild!.textContent = t('copied');
        window.setTimeout(() => (share.lastChild!.textContent = t(touch ? 'golfShare' : 'copyInvite')), 1500);
      }, () => {});
      if (touch && navigator.share) navigator.share({ title: 'Loop', text: t('golfShareText'), url: link }).catch((e: unknown) => (e as Error)?.name !== 'AbortError' && copy());
      else copy();
    }, 'send', '#dcf1f8');
    const back = (): void => (p.alone ? leave() : ask(t('leaveRoomAsk'), t('golfLeaveText'), t('leaveRoom'), leave));
    page(t('room'), back, room,
      h('div', 'gq-room', h('div', 'gf-panel', list), h('div', 'gf-panel gq-side', h('div', 'gq-num', h('span', '', t('roomCode')), h('b', '', p.code)), share, how, end)));

    let shown = ''; // qué botones hay: se rehacen solo si cambian, para no perder el foco ni un toque
    const paint = (): void => {
      const rows = standings(p, parsOf(p)).sort((a, b) => a.seat.slot - b.seat.slot);
      const lead = p.leader;
      const items = rows.map((r) => {
        const { progress: g } = r;
        const doing = !r.online ? t('golfAway') : !g ? '' : `${r.finished ? t('golfFinished') : `${t('golfHole')} ${g.hole + 1}`}${g.done.length ? ` · ${toPar(r.versus)}` : ''}`;
        const tags = [r.me ? t('you') : '', r.seat.key === lead?.key ? t('host') : '', doing].filter(Boolean).join(' · ');
        return h('li', r.me ? 'me' : r.online ? '' : 'gone', seatDot(r.seat.slot), h('div', '', h('b', '', r.seat.name), ...(tags ? [h('small', '', tags)] : [])));
      });
      while (items.length < MAX_PARTY) items.push(h('li', 'free', t('emptyPlace')));
      list.replaceChildren(...items);

      const own = rows.find((r) => r.me);
      const open = !!p.round && !!own && !own.finished;
      const key = [p.leads, open, !!p.round, p.length, p.course, lead?.key].join();
      if (key === shown) return;
      shown = key;
      const course = nextCourse(p);
      if (p.leads) {
        const seg = segmented(t('golfHowMany'), LENGTHS.map((n) => [String(n), String(n)] as const), String(p.length), (v) => {
          writePref(LENGTH_KEY, v);
          p.setLength(Number(v));
        });
        seg.querySelectorAll('input').forEach((i, k) => (i.disabled = LENGTHS[k] > course.holes.length));
        const pick = h('div', 'gq-pick', ...PLAYABLE.map((c) => {
          const img = h('img');
          img.src = c.img;
          img.alt = '';
          const card = h('span', '', img, t(c.name));
          card.style.setProperty('--back', c.back);
          return h('label', '', radio('gq-course', c === course, () => {
            pickCourse(c);
            p.setCourse(c.id);
          }), card);
        }));
        pick.setAttribute('role', 'radiogroup');
        pick.setAttribute('aria-label', t('golfPickCourse'));
        how.replaceChildren(pick, h('span', '', t('golfHowMany')), seg);
      } else how.replaceChildren();
      how.style.display = p.leads ? '' : 'none';
      const begin = (): void => {
        const busy = [...stillPlaying(standings(p, parsOf(p)))];
        const go = (): void => p.start(course.id);
        if (p.round && busy.length) ask(t('golfCutAsk').replace('{names}', nameList(busy)), t('golfCutText'), t('golfNewRound'), go);
        else go();
      };
      const kids: HTMLElement[] = [h('p', '', `${t(course.name)} · ${p.length} ${t('golfHoles')} · ${t('golfPar')} ${parOf(course.holes.slice(0, p.length))}`)];
      if (open) kids.push(gfButton(t('golfKeepPlaying'), 'sun', () => {
        hide();
        actions.play(p);
      }, 'flag'));
      if (p.leads) kids.push(gfButton(t(p.round ? 'golfNewRound' : 'golfStart'), open ? 'flat' : 'sun', begin, open ? 'again' : 'flag'));
      else if (!open) kids.push(h('p', '', t(p.round ? 'golfWaitAgain' : 'golfWaitStart').replace('{name}', lead?.name ?? '…')), h('div', 'gq-dots', h('i'), h('i'), h('i')));
      end.replaceChildren(...kids);
      if (!touch) end.querySelector('button')?.focus({ preventScroll: true });
    };
    update = paint;
    paint();
  }

  return {
    get party() {
      return party;
    },
    home,
    room,
    hide,
    leave,
    // El link de una Sala: si esta pestaña ya estaba adentro, vuelve derecho.
    open(code: string): void {
      if (load()?.code === code) void enter(code, false);
      else invite(code);
    },
  };
}
export type Friends = ReturnType<typeof createFriends>;
