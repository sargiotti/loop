// El Club: donde se descansa entre Rondas. Jugar, elegir la Pista y cuántos Hoyos, y ver la mejor tarjeta.
import { onLangChange, t } from '../../ui/strings';
import { addCss, h, onBack, segmented } from '../../ui/theme';
import { readPref, writePref } from '../../prefs';
import brian from '../../ui/img/char-brian.webp';
import wide from './img/club.webp';
import tall from './img/club-alto.webp';
import { COURSES, LENGTHS, parOf, pickCourse, pickedCourse } from '../courses';
import type { Course, Length } from '../courses';
import { bestRound } from '../records';
import { poster } from './poster';
import { gfButton, gfRound, golfStyle } from './style';
import { toPar } from './text';

const KEY = 'loop.golf.length';
const CSS = `
.gc{position:fixed;inset:0;z-index:10;overflow:hidden;background:#dff4f8 url("${wide}") 100% 60%/cover no-repeat;--l:calc(clamp(12px,3vmin,30px) + var(--sl));--r:calc(clamp(12px,3vmin,30px) + var(--sr));--t:calc(clamp(10px,3vmin,24px) + var(--st));--b:calc(clamp(12px,4vmin,40px) + var(--sb))}
.gc.off{display:none}
.gc-bar{position:absolute;top:var(--t);left:var(--l);right:var(--r);display:flex;align-items:center;gap:14px;z-index:1}
.gc-bar h1{padding:4px 18px;font-size:clamp(24px,5vmin,32px);line-height:1.25}
.gc-who{display:flex;align-items:center;gap:12px;margin-left:auto;padding:7px 18px 7px 8px;line-height:1.1}
.gc-who img{width:52px;height:52px;border-radius:9px;object-fit:cover;object-position:50% 15%;background:#cfeaf4}
.gc-who b{display:block;font-weight:800;font-size:20px}.gc-who span{color:var(--soft);font-size:16px}
.gc-menu{position:absolute;left:calc(var(--l) + 8px);bottom:var(--b);display:flex;flex-direction:column;align-items:flex-start;gap:12px}
.gc-menu .sun{min-width:320px;min-height:72px;justify-content:flex-start;text-align:left;line-height:1}
.gc-menu .sun i{width:44px;height:44px}.gc-menu .sun i svg{width:28px;height:28px}
.gc-menu .sun small{display:block;margin-top:3px;font:700 17px/1 var(--gf);color:var(--plum)}
.gf-btn:disabled{color:#8b7c92;cursor:default;background:#f6f3f4;box-shadow:0 2px 0 rgba(84,66,92,.08)}.gf-btn:disabled i{opacity:.55}
.gc.pick::before{content:"";position:absolute;inset:0;background:rgba(226,246,250,.62);-webkit-backdrop-filter:blur(9px);backdrop-filter:blur(9px)}
.gc.pick .gc-bar h1{padding:0;font-size:clamp(27px,6.4vmin,44px)}
.gc-row{--big:min(340px,72vw,calc((100dvh - 226px)/1.5));position:absolute;left:0;right:0;top:calc(var(--t) + 52px);bottom:calc(var(--b) + 78px);display:flex;align-items:center;gap:20px;padding:0 var(--r) 0 var(--l);overflow:auto hidden;overscroll-behavior:contain;touch-action:pan-x;scroll-snap-type:x proximity;scrollbar-width:none}
.gc-row::-webkit-scrollbar{display:none}
.gc-row .gp{width:calc(var(--big)*.78);margin-top:calc(var(--big)*.17);scroll-snap-align:center}
.gc-row .gp{transition:width .22s ease-out}.gc-row button.gp:not(.on):hover{filter:brightness(1.04)}
.gc-row .gp.on{width:var(--big)}.gc-row button.gp.on{box-shadow:inset 0 0 0 4px #fff,0 0 0 4px #ffc23d,var(--sh)}
@media(prefers-reduced-motion:reduce){.gc-row .gp{transition:none}}
.gc-row .gp:last-child::after{content:"";position:absolute;left:100%;width:var(--r);height:1px}
.gc-next{position:absolute;right:calc(var(--r) - 6px);top:calc(50% - 40px)}
.gc-play{position:absolute;left:50%;bottom:calc(var(--b) - 10px);transform:translateX(-50%);display:flex;align-items:center;gap:18px;padding:8px 8px 10px 24px;white-space:nowrap;font-size:19px;line-height:1.1}
.gc-play small{display:block;font-size:15px}
.gc-play .gf-btn{min-height:54px}
.gf .ui-seg{gap:2px;padding:4px;border-radius:10px;background:#e9eef4;box-shadow:none}
.gf .ui-seg span{min-width:54px;min-height:44px;border-radius:7px;color:var(--soft);font:800 21px/1 var(--gf);padding:0 10px}
.gf .ui-seg input:checked+span{background:#fff;color:var(--plum);box-shadow:0 2px 5px rgba(84,66,92,.22)}
.gf .ui-seg input:disabled{cursor:default}.gf .ui-seg input:disabled+span{color:#b3a8ba}
@media(max-height:480px){
  .gc-who img{width:38px;height:38px}.gc-who{padding:5px 14px 5px 6px}.gc-menu{gap:9px}.gc-menu .sun{min-height:60px;min-width:280px}.gc-menu .gf-btn:not(.sun){min-height:46px}
  .gc-row{--big:min(210px,calc((100dvh - 128px)/1.5));top:calc(var(--t) + 34px);bottom:calc(var(--b) + 58px)}
  .gc-play{padding:5px 6px 7px 18px}.gc-play .gf-btn{min-height:46px}
}
@media(max-width:700px) and (orientation:portrait){
  .gc{background:#dff4f8 url("${tall}") 50% 100%/cover no-repeat}
  .gc-bar{flex-wrap:wrap}.gc-bar h1{flex:1;text-align:center}.gc.pick .gc-bar h1{text-align:left}
  .gc-who{order:5;margin:0}.gc-bar h1+.gf-rnd{order:4}
  .gc-menu{left:var(--l);right:var(--r);flex-flow:row wrap}.gc-menu .sun{order:3;flex:1 1 100%;min-width:0}
  .gc-menu .gf-btn:not(.sun){flex:1 1 40%;padding:0 12px;font-size:17px;gap:8px;line-height:1.05}.gc-menu .gf-btn:not(.sun) i{margin-left:0}.gc-menu .gf-btn.mates{order:2;flex:1 1 100%;font-size:19px}
  .gc-row{--big:min(300px,72vw,calc((100dvh - 330px)/1.5));bottom:calc(var(--b) + 150px);padding:0 14vw}
  .gc-next{display:none}
  .gc-play{left:var(--l);right:var(--r);transform:none;flex-wrap:wrap;gap:8px 12px;padding:10px}.gc-play>div:first-child{flex:1;padding-left:6px}.gc-play .gf-btn{flex:1 1 100%}.gf .gc-play .ui-seg span{min-width:42px;padding:0 6px}
}
`;

export interface ClubActions {
  play(course: Course, length: Length): void;
  card(course: Course, strokes: number[], back: () => void): void; // la mejor tarjeta
  friends(): void; // Ronda con amigos
  settings(): void;
  leave(): void; // de vuelta al inicio de Loop
}

export function createClub(root: HTMLElement, actions: ClubActions) {
  golfStyle();
  addCss(CSS);
  const el = h('main', 'gf gc off');
  el.tabIndex = -1;
  root.append(el);
  let course = pickedCourse();
  const open = LENGTHS.filter((n) => n <= course.holes.length);
  let length: Length = open.find((n) => String(n) === readPref(KEY)) ?? open[0];
  let page: () => void = home;
  let dropBack: (() => void) | null = null;

  const bar = (title: string, back: () => void, ...more: HTMLElement[]): HTMLElement => {
    dropBack?.();
    dropBack = onBack(back);
    return h('header', 'gc-bar', gfRound('back', t('back'), back), h('h1', page === home ? 'gf-panel' : '', title), ...more);
  };
  const put = (draw: () => void, cls: string, ...kids: HTMLElement[]): void => {
    page = draw;
    el.className = `gf gc ${cls}`;
    el.replaceChildren(...kids);
  };
  const start = (): void => actions.play(course, length);
  const holes = (n: number): string => `${n} ${t('golfHoles')}`;

  function home(): void {
    page = home;
    course = pickedCourse();
    const best = bestRound(course.id, length);
    const face = h('img');
    face.src = brian;
    face.alt = '';
    const versus = best && best.reduce((s, v) => s + v, 0) - parOf(course.holes.slice(0, length));
    const who = h('div', 'gf-panel gc-who', face, h('div', '', h('b', '', t('char_brian')), h('span', '', versus === null ? t('golfNoBest') : `${t('golfBest')}: ${toPar(versus)}`)));
    const play = gfButton('', 'sun', start, 'flag');
    play.append(h('span', '', t('golfPlay'), h('small', '', `${t(course.name)} · ${holes(length)}`)));
    const card = gfButton(t('golfMyCard'), '', () => best && actions.card(course, best, () => card.focus()), 'card', '#dff4e4');
    card.disabled = !best;
    const mates = gfButton(t('golfFriends'), '', actions.friends, 'friends', '#ffeec2');
    mates.classList.add('mates');
    put(home, '', bar(t('golfClub'), actions.leave, who, gfRound('gear', t('settings'), actions.settings)), h('nav', 'gc-menu', play, mates, gfButton(t('golfPickCourse'), '', pick, 'map', '#dcf1f8'), card));
    play.focus({ preventScroll: true });
  }

  function pick(): void {
    page = pick;
    const note = (c: Course): string | null => (c.holes.length ? `${holes(length)} · ${t('golfPar')} ${parOf(c.holes.slice(0, length))}` : null);
    const row = h('div', 'gc-row');
    const reach = (on: HTMLElement, smooth: boolean): void => row.scrollTo({ left: on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' });
    const paint = (): HTMLElement => {
      const cards = COURSES.map((c) => {
        const el = poster(c, note(c), c.holes.length ? () => choose(c) : undefined);
        if (c === course) el.classList.add('on');
        if (c.holes.length) el.setAttribute('aria-pressed', String(c === course));
        return el;
      });
      row.replaceChildren(...cards);
      return cards[COURSES.indexOf(course)];
    };
    const choose = (c: Course): void => {
      if (c === course) return play.focus({ preventScroll: true });
      const left = row.scrollLeft;
      pickCourse((course = c));
      const on = paint();
      row.scrollLeft = left;
      reach(on, true);
      on.focus({ preventScroll: true });
    };
    // Con la rueda del mouse también se corre.
    row.addEventListener('wheel', (e) => row.scrollBy({ left: e.deltaY + e.deltaX }), { passive: true });
    const seg = segmented(t('golfHowMany'), LENGTHS.map((n) => [String(n), String(n)] as const), String(length), (v) => {
      length = Number(v) as Length;
      writePref(KEY, v);
      const left = row.scrollLeft;
      paint();
      row.scrollLeft = left;
    });
    seg.querySelectorAll('input').forEach((i, k) => (i.disabled = LENGTHS[k] > course.holes.length));
    const ask = h('div', '', t('golfHowMany'), ...(open.length < LENGTHS.length ? [h('small', '', t('golfMoreSoon'))] : []));
    const play = gfButton(t('golfPlay'), 'sun', start);
    const next = gfRound('next', t('golfMoreCourses'), () => row.scrollBy({ left: row.clientWidth * 0.6, behavior: 'smooth' }));
    next.classList.add('gc-next');
    row.addEventListener('scroll', () => (next.style.visibility = row.scrollLeft + row.clientWidth > row.scrollWidth - 30 ? 'hidden' : ''), { passive: true });
    put(pick, 'pick', bar(t('golfPickCourse'), home), row, next, h('div', 'gf-panel gc-play', ask, seg, play));
    reach(paint(), false);
    play.focus({ preventScroll: true });
  }

  onLangChange(() => {
    if (!el.classList.contains('off')) page();
  });
  return {
    show: home,
    hide(): void {
      dropBack?.();
      dropBack = null;
      el.className = 'gf gc off';
    },
  };
}
