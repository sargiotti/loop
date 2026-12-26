// Pantalla de juego del golf (G-05): datos del Hoyo, viento, palo, efecto y barra. Sin mapa: para mirar el Hoyo está el ojo de águila. Solo muestra; las decisiones van por `actions`.
import { onLangChange, t } from '../../ui/strings';
import { addCss, h } from '../../ui/theme';
import { gfRound, golfStyle, ICON } from './style';
import { clubName, lieName, toPar } from './text';
import { createBar } from './bar';
import { pangyaCss, pangyaSvg } from './pangya';
import type { BarView } from './bar';
import { createWind } from './wind';
import { FEET, PUTTER } from '../sim/clubs';
import type { Trick } from '../sim/ball';
import type { Surface } from '../sim/hole';

export interface HudActions {
  tap(at: number): void; // `at`: hora del toque (performance.now)
  club(d: number): void;
  spin(top: number, side: number): void;
  trick(): boolean; // tocar la pelota mientras vuelve la barra; false: no se está pegando
  view(): void;
  above(): void;
  pause(): void;
}
export interface Label { x: number; y: number; text: string; under?: boolean } // px; `y` es el borde de abajo; `under`: cuelga por debajo de lo que señala
export interface HudView {
  hole: number; par: number; length: number; stroke: number; versus: number;
  wind: number; windAngle: number; // m/s y ángulo relativo a la mira (0 = a favor)
  club: number; reach: number; lie: Surface; power: number;
  top: number; side: number;
  trick: Trick | 0; cue: 'idle' | 'now' | 'on'; // golpe especial que pide el efecto elegido, y si hay que apretar o ya está
  grade: number; down: number; // inclinación en grados y hacia dónde cae, contra la mira
  overhead: boolean;
  above: boolean;
}

const CSS = `
.gh{position:fixed;inset:0;z-index:5;pointer-events:none;transition:opacity .25s;--l:calc(var(--p) + var(--sl));--r:calc(var(--p) + var(--sr));--t:calc(var(--p) + var(--st));--b:calc(var(--p) + var(--sb));--c:150px}
.gh.off{opacity:0}.gh.off *{pointer-events:none!important}
.gh button,.gh .gbar{pointer-events:auto}
.gh-top{position:absolute;top:var(--t);left:var(--l);display:flex;align-items:center;gap:12px}
.gh-hole{display:flex;align-items:center;min-height:50px;padding:5px 18px;line-height:1.15}
.gh-hole b{display:block;font-weight:800;font-size:21px;line-height:1.05}
.gh-hole span{display:block;color:var(--soft);font-size:16px}.gh-hole i{font-style:normal}
.gh-hole>div+div{margin-left:16px;padding-left:16px;border-left:2px solid var(--edge)}
.gw{position:absolute;top:var(--t);right:var(--r);width:136px;height:136px}
.gh-eye,.gh-above{position:absolute;top:calc(var(--t) + 150px);right:var(--r)}.gh-above{right:calc(var(--r) + 60px)}
.touch .gh-eye,.touch .gh-above{top:var(--t)}.touch .gh-above{right:calc(var(--r) + 52px)}
.gw svg{display:block;width:100%;height:100%;overflow:visible}.gw text{font:800 20px var(--gf)}
/* El palo y la barra son una sola pieza: la pelota en el círculo, la punta del palo asomando por detrás y la barra que sale del costado. */
.gh-left{position:absolute;left:var(--l);bottom:var(--b);width:var(--c);height:var(--c);isolation:isolate}
.gh-head{position:absolute;z-index:-1;left:calc(var(--c) * -.08);bottom:calc(var(--c) * .72);width:calc(var(--c) * 1.2);height:calc(var(--c) * 1.2)}
.gh-left .gh-turn{position:absolute;bottom:calc(var(--c) * .82 - 22px);display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:var(--paper);color:var(--plum);box-shadow:var(--sh);cursor:pointer;touch-action:manipulation}
.gh-left .gh-turn:active{background:var(--edge)}.gh-turn svg{width:24px;height:24px}
.gh-turn.less{left:max(calc(4px - var(--l)),calc(var(--c) * .08 - 22px))}.gh-turn.more{left:calc(var(--c) * .92 - 22px)}
.gh-name{position:absolute;left:calc(var(--c) + 24px);bottom:calc(var(--c) * .5 + 42px);color:var(--paper);-webkit-text-stroke:.24em var(--plum);paint-order:stroke fill;white-space:nowrap;line-height:1.1}
.gh-name b,.gh-name span{display:block}.gh-name b{font-weight:800;font-size:26px}.gh-name span{font-weight:800;font-size:20px}
.gh-lies{position:absolute;left:calc(var(--c) + 20px);bottom:calc(var(--c) * .5 + 104px);display:flex;gap:8px}
.gh-lies .gf-chip{line-height:1;white-space:nowrap}.gh-lies .low{background:#ffe3d9}
.gh-slope svg{width:16px;height:16px;display:block}.gh-slope.low{background:#ffe3d9}
.gh-ball{position:absolute;inset:0;width:100%;height:100%;padding:0;border:calc(var(--c) * .07) solid var(--paper);border-radius:50%;background:radial-gradient(circle,rgba(34,28,48,.55) 0 1.8px,transparent 2.5px) 0 0/15px 15px,radial-gradient(circle,rgba(34,28,48,.55) 0 1.8px,transparent 2.5px) 7.5px 7.5px/15px 15px,radial-gradient(circle at 36% 30%,#fff 0 30%,#eef1f6 62%,#cfd6e2);box-shadow:var(--sh),inset 0 0 0 calc(var(--c) * .03) #3f93e4,inset 0 0 0 calc(var(--c) * .05) rgba(84,66,92,.16);cursor:pointer;touch-action:none;transition:transform .12s;transform-origin:10% 90%}
.gh-ball.big{transform:scale(1.45);z-index:2}
.gh-ball::after{content:"";position:absolute;left:12px;right:12px;top:50%;border-top:2px solid rgba(84,66,92,.12)}
.gh-ball i{position:absolute;left:50%;top:50%;width:18px;height:18px;margin:-9px;border-radius:50%;background:var(--coral);box-shadow:0 0 0 3px #fff,0 2px 5px rgba(84,66,92,.4)}
/* Golpe especial: la flecha a apretar, en la mitad de la pelota que deja libre el punto. */
.gh-ball svg{position:absolute;left:50%;top:73%;width:30%;transform:translate(-50%,-50%);opacity:.5;transition:opacity .15s}
.gh-ball.back svg{top:27%;transform:translate(-50%,-50%) rotate(180deg)}
.gh-ball.plain svg{display:none}
.gh-ball.now svg{opacity:1;animation:ghcue .42s ease-in-out infinite alternate}
.gh-ball.on svg{opacity:1;width:36%}.gh-ball.on path{fill:var(--sun)}
@keyframes ghcue{to{scale:1.22}}
.gh-tip.trick{font-size:18px;font-weight:800;animation:ghin .2s ease-out}.gh-tip svg{width:20px;height:20px;margin-left:-3px}
@keyframes ghin{from{opacity:0;translate:0 -8px}}
@media(prefers-reduced-motion:reduce){.gh-ball.now svg,.gh-tip.trick{animation:none}}
.gbar{position:absolute;left:calc(var(--l) + var(--c) - 16px);bottom:calc(var(--b) + var(--c) * .5 - 55px);width:min(720px,calc(100vw - var(--l) - var(--r) - var(--c) + 16px));height:104px;cursor:pointer;touch-action:none}
.gh-hit{display:none;flex:none;width:104px;height:104px;padding:0;border:0;border-radius:50%;background:var(--sun);box-shadow:0 5px 0 var(--sun2),0 12px 22px rgba(84,66,92,.26);color:var(--plum);font:800 25px/1 var(--gf);cursor:pointer;touch-action:none}
.gh-hit:active{transform:translateY(3px);box-shadow:0 2px 0 var(--sun2)}
.gh-tip{position:absolute;left:50%;top:var(--t);transform:translateX(-50%);max-width:calc(100vw - 20px)}
.gh-tip:empty{display:none}
.gh-pop{position:absolute;left:0;right:0;top:24%;text-align:center;font:800 clamp(42px,11vmin,96px)/1 var(--gf);color:var(--paper);-webkit-text-stroke:.16em var(--plum);paint-order:stroke fill;opacity:0}
.gh-pop small{display:block;margin-top:.15em;color:var(--paper);font:800 .42em/1.2 var(--gf);-webkit-text-stroke:.22em var(--plum);paint-order:stroke fill}
.gh-pop.on{animation:ghpop var(--d,1.4s) cubic-bezier(.2,1.2,.3,1) both}
.gh-pop.gold{color:var(--sun)}
.gh-pop.high{top:12%}
@keyframes ghpop{0%{opacity:0;transform:scale(.7)}12%{opacity:1;transform:scale(1)}80%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1)}}
.gh-tag{position:absolute;left:0;top:0;padding:3px 12px;border-radius:8px;background:var(--coral);color:#4a2430;font-weight:800;font-size:18px;line-height:1.25;white-space:nowrap;box-shadow:0 4px 10px rgba(84,66,92,.25)}
.gh-tag::after{content:"";position:absolute;left:50%;bottom:-6px;margin-left:-7px;border:7px solid transparent;border-top-color:var(--coral);border-bottom:0}
.gh-tag.under::after{bottom:auto;top:-6px;border:7px solid transparent;border-bottom-color:var(--coral);border-top:0}
.gh-tag.land{background:var(--paper);color:var(--plum)}.gh-tag.land::after{display:none}
.gh-title{position:fixed;z-index:5;pointer-events:none;left:calc(7vw + var(--sl));bottom:14%;color:var(--paper);-webkit-text-stroke:.14em var(--plum);paint-order:stroke fill;opacity:0;transition:opacity .5s}
.gh-title.on{opacity:1}
.gh-title b{display:block;font:800 clamp(50px,13vmin,112px)/1 var(--gf);-webkit-text-stroke:.13em var(--plum)}
.gh-title span{font:800 clamp(21px,4.4vmin,32px)/1.2 var(--gf);-webkit-text-stroke:.24em var(--plum);paint-order:stroke fill}
/* Con el dedo: los datos del Hoyo en un renglón y casi sin fondo, botón de pegar abajo a la derecha y el viento arriba, bajo el ojo. */
.touch .gh .gf-rnd{width:44px;height:44px}
.touch .gh-top{gap:8px}.touch .gh-top>*{background:rgba(255,253,249,.72);box-shadow:none}
.touch .gh-hole{min-height:30px;padding:0 10px;border-radius:9px;white-space:nowrap}
.touch .gh-hole>div{display:flex;align-items:baseline;gap:6px}.touch .gh-hole>div+div{margin-left:9px;padding-left:9px;border-color:rgba(84,66,92,.22)}
.touch .gh-hole b,.touch .gh-hole span{color:var(--plum);font-size:14px;line-height:1.2}
.touch .gh-hole .more{display:none}
.touch .gh-hit{display:block;position:absolute;right:var(--r);bottom:calc(var(--b) + 4px)}
.touch .gw{top:calc(var(--t) + 54px);bottom:auto;right:calc(var(--r) + 2px);width:88px;height:88px}
@media(max-width:1120px),(max-height:480px){
  .gh{--c:124px}
  .gh-hole{min-height:48px;padding:4px 13px}.gh-hole b{font-size:18px}.gh-hole span{font-size:14px}.gh-hole>div+div{margin-left:11px;padding-left:11px}
  .gh-name b{font-size:21px}.gh-name span{font-size:17px}
  .gh-lies{flex-direction:column-reverse;align-items:flex-start;gap:5px;bottom:calc(var(--c) * .5 + 88px)}.gh-lies .gf-chip{min-height:28px;padding:0 9px;font-size:14px}
  .gw{width:104px;height:104px}.gh-eye,.gh-above{top:calc(var(--t) + 114px)}
  .touch .gh-hit{width:92px;height:92px;font-size:22px}
  .touch .gbar{width:calc(100vw - var(--l) - var(--r) - var(--c) - 90px)}
}
@media(max-height:480px){.gh{--c:112px}.gh-tip{min-height:30px;font-size:15px;left:calc(50% + 44px)}.touch .gw{width:76px;height:76px}}
/* Parado, el círculo cuelga de la punta de la barra y el palo asoma hacia el costado. */
@media(max-width:700px) and (orientation:portrait){
  .gh{--c:98px}
  .gbar,.touch .gbar{width:calc(100vw - 16px);left:8px;bottom:calc(var(--b) + 106px)}
  .gh-tip{top:calc(var(--t) + 54px);left:var(--l);transform:none}
  .touch .gh-hit{width:96px;height:96px}
  .gh-left{left:8px;bottom:calc(var(--b) + 46px)}
  .gh-head{left:calc(var(--c) - 46px);bottom:0;width:116px;height:116px}
  .gh-left .gh-turn{bottom:-50px}.gh-turn.less{left:112px}.gh-turn.more{left:calc(100vw - var(--r) - 156px)}
  .gh-name{left:154px;width:calc(100vw - var(--r) - 308px);bottom:-44px;text-align:center}.gh-name b{font-size:15px;white-space:normal}.gh-name span{font-size:15px}
  .gh-lies{left:0;bottom:-46px}.gh-lies .gf-chip{padding:0 7px;font-size:13px}.gh-slope{position:absolute;left:0;bottom:186px}
}
@media(max-width:380px) and (orientation:portrait){.touch .gh-hit{width:84px;height:84px;font-size:20px}.gh-turn.less{left:100px}.gh-turn.more{left:calc(100vw - var(--r) - 144px)}.gh-name{left:142px;width:calc(100vw - var(--r) - 284px)}.gh-name b{font-size:14px}}
${pangyaCss}`;
const arrow = (fill: string): string => `<svg viewBox="-20 -20 40 40" aria-hidden="true"><path d="M0-17 12 1H5v15H-5V1h-7z" fill="${fill}" stroke="#54425c" stroke-width="3" stroke-linejoin="round"/></svg>`;

// `head`: canvas con la punta del palo elegido, que dibuja render/club-view.ts.
export function createHud(root: HTMLElement, actions: HudActions, head: HTMLCanvasElement) {
  golfStyle();
  addCss(CSS);
  const el = h('div', 'gf gh off');
  const pauseBtn = gfRound('pause', t('golfPause'), actions.pause);
  const holeText = h('div');
  const strokeText = h('div');
  const top = h('div', 'gh-top', pauseBtn, h('div', 'gf-panel gh-hole', holeText, strokeText));
  const view = gfRound('eye', t('golfView'), actions.view);
  view.classList.add('gh-eye');
  const above = gfRound('top', t('golfTop'), actions.above); // solo con el ojo de águila abierto
  above.classList.add('gh-above');
  if (!document.documentElement.classList.contains('touch')) {
    view.append(h('kbd', '', 'O'));
    above.append(h('kbd', '', 'C'));
  }
  const wind = createWind();

  const arrowButton = (icon: 'back' | 'next', label: string, d: number): HTMLButtonElement => {
    const b = h('button', `gh-turn ${d > 0 ? 'less' : 'more'}`);
    b.type = 'button';
    b.innerHTML = ICON[icon];
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => actions.club(d));
    return b;
  };
  const less = arrowButton('back', t('golfLessClub'), 1);
  const more = arrowButton('next', t('golfMoreClub'), -1);
  const clubText = h('b');
  const clubReach = h('span');
  const lie = h('span', 'gf-chip');
  const slope = h('span', 'gf-chip gh-slope');
  const slopeArrow = h('span');
  slopeArrow.innerHTML = arrow('#3f93e4');
  const slopeText = h('span');
  slope.append(slopeArrow, slopeText);
  head.className = 'gh-head';

  const dot = h('i');
  const ball = h('button', 'gh-ball plain', dot);
  ball.type = 'button';
  ball.insertAdjacentHTML('beforeend', arrow('#cfd6e2'));
  ball.setAttribute('aria-label', t('golfSpin'));
  // Al apretarla crece para que el dedo no la tape. Un toque marca ese punto; arrastrando, el punto se mueve lo mismo que el dedo.
  let grab: { x: number; y: number; top: number; side: number; k: number; moved: boolean } | null = null;
  const spin = (x: number, y: number): void => {
    const l = Math.max(1, Math.hypot(x, y));
    actions.spin(Math.abs(y / l) < 0.15 ? 0 : y / l, Math.abs(x / l) < 0.15 ? 0 : x / l);
  };
  ball.addEventListener('pointerdown', (e) => {
    if (actions.trick()) return;
    ball.setPointerCapture(e.pointerId);
    const r = ball.getBoundingClientRect();
    const k = r.width * 0.33;
    grab = { x: e.clientX, y: e.clientY, top: (r.top + r.height / 2 - e.clientY) / k, side: (e.clientX - r.left - r.width / 2) / k, k: k * 1.7, moved: false };
    spin(grab.side, grab.top);
    ball.classList.add('big');
  });
  ball.addEventListener('pointermove', (e) => {
    if (!grab) return;
    grab.moved ||= Math.hypot(e.clientX - grab.x, e.clientY - grab.y) > 4;
    if (grab.moved) spin(grab.side + (e.clientX - grab.x) / grab.k, grab.top - (e.clientY - grab.y) / grab.k);
  });
  for (const k of ['pointerup', 'pointercancel'] as const) {
    ball.addEventListener(k, () => {
      grab = null;
      ball.classList.remove('big');
    });
  }
  const hit = h('button', 'gh-hit', t('golfSwing'));
  hit.type = 'button';
  hit.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    actions.tap(e.timeStamp);
  });
  const left = h('div', 'gh-left', head, ball, less, more, h('div', 'gh-name', clubText, clubReach), h('div', 'gh-lies', lie, slope));
  const bar = createBar(actions.tap);
  const tip = h('p', 'gf-chip gh-tip');
  const pop = h('div', 'gh-pop');
  const pangya = h('div', 'gh-pangya');
  pangya.innerHTML = pangyaSvg;
  pangya.setAttribute('role', 'img');
  pangya.setAttribute('aria-label', t('golfNailed'));
  const tag = h('div', 'gh-tag');
  const land = h('div', 'gh-tag land');
  // Los cartelitos van adonde apuntan, pero sin salirse ni taparse con lo que está fijo ni entre ellos.
  let room: { top: number; floor: number; corner: { left: number; top: number; bottom: number } } | null = null; // lugar libre; se mide de nuevo si cambia la pantalla
  window.addEventListener('resize', () => (room = null));
  const TAG = 30; // alto
  const GAP = 6;
  // El rincón de la derecha: el viento y los botones de la vista
  const corner = (): { left: number; top: number; bottom: number } => {
    const r = [wind.el, view, above].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect());
    return { left: Math.min(...r.map((q) => q.left)), top: Math.min(...r.map((q) => q.top)), bottom: Math.max(...r.map((q) => q.bottom)) };
  };
  const wide = new Map<HTMLElement, { text: string; w: number }>(); // ancho de cada cartelito: medirlo en cada cuadro frena
  const fit = (e: HTMLElement, p: Label): { x: number; y: number; w: number } => {
    e.style.display = '';
    if (wide.get(e)?.text !== p.text) {
      e.textContent = p.text;
      wide.set(e, { text: p.text, w: e.offsetWidth });
    }
    room ??= { top: Math.max(top.getBoundingClientRect().bottom, tip.getBoundingClientRect().bottom) + GAP * 2 + TAG, floor: Math.min(bar.canvas.getBoundingClientRect().top + 8, hit.offsetParent ? hit.getBoundingClientRect().top - GAP : Infinity), corner: corner() };
    const { w } = wide.get(e)!;
    const x = Math.min(window.innerWidth - w / 2 - GAP, Math.max(w / 2 + GAP, p.x));
    let y = Math.min(room.floor, Math.max(room.top, p.y));
    const { left: l, top: t0, bottom: b0 } = room.corner;
    if (x + w / 2 > l - GAP && y > t0 - GAP && y - TAG < b0 + GAP) y = t0 < window.innerHeight / 2 ? b0 + GAP + TAG : t0 - GAP;
    return { x, y, w };
  };
  const put = (e: HTMLElement, p: { x: number; y: number }): void => {
    e.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-100%)`;
  };
  const title = h('div', 'gf gh-title');
  el.append(top, view, above, wind.el, bar.canvas, left, tip, hit, pop, pangya, tag, land);
  root.append(el, title);
  for (const b of el.querySelectorAll('button')) b.tabIndex = -1; // el teclado juega; no roba el Espacio

  let last: HudView | null = null;
  const set = (v: HudView): void => {
    last = v;
    holeText.replaceChildren(h('b', '', `${t('golfHole')} ${v.hole}`), h('span', '', `${t('golfPar')} ${v.par}`, h('i', 'more', ` · ${v.length} y`)));
    strokeText.replaceChildren(h('b', '', `${t('golfStroke')} ${v.stroke}`), h('span', v.versus ? '' : 'more', h('i', 'more', `${t('golfTotal')}: `), toPar(v.versus)));
    wind.set(v.wind, v.windAngle);
    clubText.textContent = clubName(v.club).replace(/ (?=\d)/, '\u00a0'); // «Sand wedge» puede ir en dos renglones; «Hierro 6», no
    clubReach.textContent = v.club === PUTTER ? `${Math.round(v.reach * FEET)} ft` : `${Math.round(v.reach)} y`;
    lie.classList.toggle('low', v.power < 1);
    lie.textContent = `${lieName(v.lie)} · ${Math.round(v.power * 100)} %`;
    const k = ball.clientWidth * 0.4 || 30;
    dot.style.transform = `translate(${v.side * k}px,${-v.top * k}px)`;
    ball.classList.toggle('plain', !v.trick);
    ball.classList.toggle('back', v.trick < 0);
    ball.classList.toggle('now', !!v.trick && v.cue === 'now');
    ball.classList.toggle('on', !!v.trick && v.cue === 'on');
    slope.style.display = v.grade < 1 ? 'none' : '';
    slope.title = t('golfSlope');
    slopeText.textContent = `${Math.round(v.grade)}°`;
    slopeArrow.style.transform = `rotate(${v.down}rad)`;
    slope.classList.toggle('low', v.grade >= 4);
    view.setAttribute('aria-pressed', String(v.overhead));
    above.setAttribute('aria-pressed', String(v.above));
    if ((above.style.display === '') !== v.overhead) room = null;
    above.style.display = v.overhead ? '' : 'none';
  };
  onLangChange(() => {
    hit.textContent = t('golfSwing');
    if (last) set(last);
  });

  return {
    el,
    top, // la fila de arriba a la izquierda: con amigos suma el puesto
    bar: (v: BarView): void => bar.draw(v),
    set,
    show(on: boolean): void {
      el.classList.toggle('off', !on);
    },
    // Durante el vuelo quedan solo la distancia y el viento; la barra y el palo se quedan un momento, para ver dónde cayó el toque.
    playing(on: boolean): void {
      for (const e of [hit, view, above]) e.style.visibility = on ? '' : 'hidden';
    },
    showBar(on: boolean): void {
      bar.canvas.style.visibility = left.style.visibility = on ? '' : 'hidden';
    },
    tip(text: string, trick: Trick | 0 = 0): void {
      if (tip.textContent === text) return;
      tip.textContent = text;
      tip.classList.toggle('trick', !!trick);
      if (trick) {
        tip.insertAdjacentHTML('afterbegin', arrow('var(--sun)'));
        if (trick < 0) (tip.firstElementChild as SVGElement).style.transform = 'rotate(180deg)';
      }
      room = null;
    },
    nailed(): void {
      pop.className = 'gh-pop';
      pangya.className = 'gh-pangya';
      void pangya.offsetWidth; // vuelve a empezar la animación
      pangya.className = 'gh-pangya on';
    },
    pop(text: string, small = '', gold = false, seconds = 1.5, high = false): void {
      pangya.className = 'gh-pangya';
      pop.replaceChildren(text, ...(small ? [h('small', '', small)] : []));
      pop.style.setProperty('--d', `${seconds}s`);
      pop.className = 'gh-pop';
      void pop.offsetWidth; // vuelve a empezar la animación
      pop.className = `gh-pop on${gold ? ' gold' : ''}${high ? ' high' : ''}`;
    },
    // Al embocar quedan solo el Hoyo y el festejo.
    party(on: boolean): void {
      wind.el.style.visibility = on ? 'hidden' : '';
    },
    title(name: string | null, sub = ''): void {
      if (name !== null) title.replaceChildren(h('b', '', name), h('span', '', sub));
      title.classList.toggle('on', name !== null);
    },
    // Cartelitos de la bandera y de dónde cae el Golpe; null = no se ve. El segundo va del lado contrario a la bandera: arriba o abajo de su marca.
    labels(flag: Label | null, fall: Label | null): ({ x: number; y: number; w: number } | null)[] { // dónde quedaron
      const a = flag && fit(tag, flag);
      if (flag) tag.classList.toggle('under', !!flag.under);
      const b = fall && fit(land, { ...fall, y: fall.y + (a && a.y > fall.y ? -14 : 48) });
      if (a && b && Math.abs(a.x - b.x) < (a.w + b.w) / 2 + GAP && Math.abs(a.y - b.y) < TAG + GAP) {
        const under = Math.max(a.y, b.y - 1) + TAG + GAP;
        if (under <= room!.floor) b.y = under;
        else a.y = b.y - TAG - GAP;
      }
      if (a) put(tag, a);
      else tag.style.display = 'none';
      if (b) put(land, b);
      else land.style.display = 'none';
      return [a, b];
    },
  };
}
export type GolfHud = ReturnType<typeof createHud>;
