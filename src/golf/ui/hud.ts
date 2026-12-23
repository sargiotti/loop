// Pantalla de juego del golf: datos del Hoyo, viento, palo, efecto, mapa y barra. Solo muestra; las decisiones van por `actions`.
import { onLangChange, t } from '../../ui/strings';
import { addCss, h, iconButton, installTheme, svgIcon } from '../../ui/theme';
import { clubName, lieName, toPar } from './text';
import { createBar } from './bar';
import type { BarView } from './bar';
import type { HoleMap } from './map';
import type { Surface } from '../sim/hole';

export interface HudActions {
  tap(at: number): void; // `at`: hora del toque (performance.now)
  club(d: number): void;
  spin(top: number, side: number): void;
  view(): void;
  exit(): void;
  mute(): void;
}
export interface HudView {
  hole: number; par: number; length: number; stroke: number; versus: number;
  pin: number; rise: number; // yardas a la bandera y metros de desnivel
  wind: number; windAngle: number; // m/s y ángulo relativo a la mira (0 = a favor)
  club: number; reach: number; lie: Surface; power: number;
  top: number; side: number;
  overhead: boolean;
}

const CSS = `
.gh{position:fixed;inset:0;z-index:5;pointer-events:none;color:var(--cream);font:600 18px/1.1 var(--font);text-shadow:0 1px 3px rgba(0,0,0,.55);transition:opacity .25s;--p:clamp(8px,2.2vh,18px)}
.gh.off{opacity:0}.gh.off *{pointer-events:none!important}
.gh button{pointer-events:auto}
.gh-box{position:absolute;background:var(--glass);border-radius:12px;box-shadow:inset 0 0 0 1px var(--line);padding:9px 14px}
.gh-hole{top:calc(var(--p) + var(--st));left:calc(var(--p) + var(--sl) + 52px)}
.gh-hole b{font:italic 800 25px/1 var(--font);text-transform:uppercase}
.gh-hole p{margin:4px 0 0;color:var(--mute);font-size:17px}
.gh-hole p span{color:var(--cream)}
.gh-tools{position:absolute;top:calc(var(--p) + var(--st));left:calc(var(--p) + var(--sl));display:grid;gap:8px}
.gh-right{position:absolute;top:calc(var(--p) + var(--st));right:calc(var(--p) + var(--sr));display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.gh-right .gh-box{position:static}
.gh-pin{text-align:right}
.gh-pin b{font:italic 800 38px/.95 var(--font)}
.gh-pin small{font-size:.55em}
.gh-pin p{margin:3px 0 0;color:var(--mute);font-size:16px}
.gh-wind{display:flex;align-items:center;gap:10px}
.gh-wind svg{width:42px;height:42px}
.gh-wind b{font:italic 800 26px/1 var(--font)}
.gh-map{padding:7px;line-height:0}
.gh-map canvas{height:clamp(110px,27vh,250px);display:block}
.gh-club{left:calc(var(--p) + var(--sl));bottom:calc(var(--p) + var(--sb));width:226px}
.gh-club>div{display:flex;align-items:center;justify-content:space-between;gap:6px}
.gh-club .ui-icon{width:40px;height:40px;background:var(--fill)}
.gh-club b{display:block;text-align:center;font:italic 800 23px/1 var(--font);text-transform:uppercase}
.gh-club span{display:block;text-align:center;color:var(--mute);font-size:16px;margin-top:3px}
.gh-club p{margin:8px 0 0;padding-top:7px;border-top:1px solid var(--line);display:flex;justify-content:space-between;font-size:17px}
.gh-club p.low em{color:#ffb39a}
.gh em{font-style:normal}
.gbar{position:absolute;left:50%;bottom:calc(var(--p) + var(--sb));transform:translateX(-50%);width:min(620px,calc(100vw - 500px));height:98px}
.gh-tip{position:absolute;left:50%;top:calc(var(--p) + var(--st));transform:translateX(-50%);margin:0;padding:7px 14px;border-radius:9px;background:var(--glass);white-space:nowrap;font-size:17px}
.gh-tip:empty{display:none}
.gh-act{position:absolute;right:calc(var(--p) + var(--sr));bottom:calc(var(--p) + var(--sb));display:flex;align-items:flex-end;gap:10px}
.gh-ball{position:relative;width:88px;height:88px;padding:0;border:0;border-radius:50%;background:radial-gradient(circle at 38% 32%,#fff,#dfe3e2 55%,#aab1b1);cursor:pointer;touch-action:none;box-shadow:0 2px 10px rgba(0,0,0,.35)}
.gh-ball i{position:absolute;left:50%;top:50%;width:18px;height:18px;margin:-9px;border-radius:50%;background:var(--red);box-shadow:0 0 0 2px #fff}
.gh-ball::after{content:"";position:absolute;inset:44px 12px auto;border-top:1px solid rgba(14,16,18,.2)}
.gh-hit{width:88px;height:88px;border:0;border-radius:50%;background:var(--cream);color:var(--ink);font:italic 800 25px/1 var(--font);cursor:pointer;touch-action:none}
.gh-hit:active{transform:scale(.95);background:#fff}
.touch .gh-hit{width:112px;height:112px}
.gh-pop{position:absolute;left:0;right:0;top:27%;text-align:center;font:italic 800 clamp(40px,11vh,104px)/1 var(--font);text-transform:uppercase;opacity:0;text-shadow:0 3px 0 rgba(14,16,18,.35),0 2px 18px rgba(0,0,0,.35)}
.gh-pop small{display:block;font:600 .34em/1.3 var(--font);letter-spacing:.05em}
.gh-pop.on{animation:ghpop var(--d,1.4s) cubic-bezier(.2,1.2,.3,1) both}
.gh-pop.gold{color:#ffd45c}
@keyframes ghpop{0%{opacity:0;transform:scale(1.5)}12%{opacity:1;transform:scale(1)}80%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1)}}
.gh-tag{position:absolute;left:0;top:0;padding:2px 9px;border-radius:7px;background:var(--red);font:italic 800 18px/1.25 var(--font);text-shadow:none;white-space:nowrap}
.gh-title{position:fixed;z-index:5;pointer-events:none;color:var(--cream);text-shadow:0 2px 14px rgba(0,0,0,.45);left:8%;bottom:16%;opacity:0;transition:opacity .5s}
.gh-title.on{opacity:1}
.gh-title b{display:block;font:italic 800 clamp(48px,14vh,120px)/.95 var(--font);text-transform:uppercase}
.gh-title span{font-family:var(--font);font-weight:600;font-size:clamp(20px,4vh,32px);letter-spacing:.04em}
@media(max-width:900px),(max-height:480px){
  .gh{font-size:16px}.gh-club{width:176px;padding:6px 8px}.gh-club b{font-size:18px}.gh-club span,.gh-club p{font-size:14px}.gh-club p{margin-top:5px;padding-top:5px}
  .gbar{width:calc(100vw - 460px - var(--sl) - var(--sr));height:80px;left:calc(50% - 20px)}.gh-tip{font-size:15px;padding:5px 11px}
  .gh-ball{width:66px;height:66px}.gh-ball::after{inset:33px 9px auto}.touch .gh-hit{width:96px;height:96px}
  .gh-pin b{font-size:28px}.gh-wind svg{width:32px;height:32px}.gh-wind b{font-size:21px}.gh-map canvas{height:96px}.gh-hole b{font-size:20px}.gh-box{padding:6px 10px}
}
@media(max-width:700px) and (orientation:portrait){.gh-club{width:154px}.gh-club .ui-icon{width:34px;height:40px}.gh-act{gap:7px}.touch .gh-hit{width:92px;height:92px}.gbar{width:calc(100vw - 24px);left:50%;bottom:calc(140px + var(--sb))}.gh-tip{top:auto;bottom:calc(224px + var(--sb))}}
`;
const ARROW = '<svg viewBox="-20 -20 40 40" aria-hidden="true"><path d="M0-17 11 1H4v15h-8V1h-7z" fill="currentColor" stroke="#0e1012" stroke-width="2" stroke-linejoin="round"/></svg>';
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="3.4" fill="currentColor"/></svg>';

export function createHud(root: HTMLElement, actions: HudActions, muted: boolean) {
  installTheme();
  addCss(CSS);
  const el = h('div', 'gh off');
  const hole = h('div', 'gh-box gh-hole');
  const back = iconButton('back', t('exitToMenu'), actions.exit);
  const sound = iconButton(muted ? 'soundOff' : 'soundOn', t('sound'), actions.mute);
  const view = iconButton('settings', t('golfView'), actions.view);
  view.innerHTML = EYE;
  const tools = h('div', 'gh-tools', back, sound, view);
  const pin = h('div', 'gh-box gh-pin');
  const wind = h('div', 'gh-box gh-wind');
  const arrow = h('span');
  arrow.innerHTML = ARROW;
  const windText = h('b');
  wind.append(arrow, windText);
  const mini = h('canvas');
  const mapBox = h('div', 'gh-box gh-map', mini);
  const right = h('div', 'gh-right', pin, wind, mapBox);

  const less = iconButton('back', t('golfLessClub'), () => actions.club(1));
  const more = iconButton('back', t('golfMoreClub'), () => actions.club(-1));
  more.style.transform = 'scaleX(-1)';
  const clubText = h('b');
  const clubReach = h('span');
  const lie = h('p');
  const club = h('div', 'gh-box gh-club', h('div', '', less, h('div', '', clubText, clubReach), more), lie);

  const dot = h('i');
  const ball = h('button', 'gh-ball', dot);
  ball.type = 'button';
  const pick = (e: PointerEvent): void => {
    const r = ball.getBoundingClientRect();
    const k = r.width * 0.36;
    let [x, y] = [(e.clientX - r.left - r.width / 2) / k, (r.top + r.height / 2 - e.clientY) / k];
    const l = Math.max(1, Math.hypot(x, y));
    [x, y] = [x / l, y / l];
    actions.spin(Math.abs(y) < 0.18 ? 0 : y, Math.abs(x) < 0.18 ? 0 : x);
  };
  ball.addEventListener('pointerdown', (e) => {
    ball.setPointerCapture(e.pointerId);
    pick(e);
  });
  ball.addEventListener('pointermove', (e) => ball.hasPointerCapture(e.pointerId) && pick(e));
  const hit = h('button', 'gh-hit', t('golfSwing'));
  hit.type = 'button';
  hit.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    actions.tap(e.timeStamp);
  });
  const act = h('div', 'gh-act', ball, hit);
  const bar = createBar();
  const tip = h('p', 'gh-tip');
  const pop = h('div', 'gh-pop');
  const tag = h('div', 'gh-tag');
  const title = h('div', 'gh-title');
  el.append(tools, hole, right, club, bar.canvas, tip, act, pop, tag);
  root.append(el, title);
  for (const b of el.querySelectorAll('button')) b.tabIndex = -1; // el teclado juega; no roba el Espacio

  let last: HudView | null = null;
  let map: HoleMap | null = null;
  let pin2: { x: number; z: number } | null = null;
  const set = (v: HudView): void => {
    last = v;
    hole.replaceChildren(h('b', '', `${t('golfHole')} ${v.hole} · ${t('golfPar')} ${v.par}`), h('p', '', `${v.length} y · ${t('golfStroke')} `, h('span', '', String(v.stroke)), ` · ${t('golfTotal')} `, h('span', '', toPar(v.versus))));
    const y = v.pin < 20 ? v.pin.toFixed(1) : String(Math.round(v.pin));
    pin.replaceChildren(h('b', '', y, h('small', '', ' y')));
    if (Math.abs(v.rise) >= 0.5) pin.append(h('p', '', `${Math.abs(v.rise).toFixed(1)} m ${t(v.rise > 0 ? 'golfUphill' : 'golfDownhill')}`));
    arrow.style.transform = `rotate(${v.windAngle}rad)`;
    arrow.style.opacity = v.wind ? '1' : '.3';
    windText.textContent = `${v.wind} m`;
    clubText.textContent = clubName(v.club);
    clubReach.textContent = `${v.reach < 20 ? v.reach : Math.round(v.reach)} y`;
    lie.className = v.power < 1 ? 'low' : '';
    lie.replaceChildren(h('span', '', lieName(v.lie)), h('em', '', `${Math.round(v.power * 100)} %`));
    lie.firstElementChild!.setAttribute('style', 'margin:0;color:inherit;font-size:inherit');
    const k = ball.clientWidth * 0.36 || 30;
    dot.style.transform = `translate(${v.side * k}px,${-v.top * k}px)`;
    view.style.background = v.overhead ? 'var(--cream)' : '';
    view.style.color = v.overhead ? 'var(--ink)' : '';
  };
  onLangChange(() => {
    hit.textContent = t('golfSwing');
    if (last) set(last);
  });

  return {
    el,
    bar: (v: BarView): void => bar.draw(v),
    set,
    show(on: boolean): void {
      el.classList.toggle('off', !on);
    },
    // Durante el vuelo quedan solo la distancia y el viento; la barra se queda un momento, para ver dónde cayó el toque.
    playing(on: boolean): void {
      for (const e of [club, act, view]) e.style.visibility = on ? '' : 'hidden';
    },
    showBar(on: boolean): void {
      bar.canvas.style.visibility = on ? '' : 'hidden';
    },
    tip(text: string): void {
      if (tip.textContent !== text) tip.textContent = text;
    },
    muted(on: boolean): void {
      sound.innerHTML = svgIcon(on ? 'soundOff' : 'soundOn');
    },
    pop(text: string, small = '', gold = false, seconds = 1.5): void {
      pop.replaceChildren(text, ...(small ? [h('small', '', small)] : []));
      pop.style.setProperty('--d', `${seconds}s`);
      pop.className = 'gh-pop';
      void pop.offsetWidth; // vuelve a empezar la animación
      pop.className = `gh-pop on${gold ? ' gold' : ''}`;
    },
    title(name: string | null, sub = ''): void {
      if (name !== null) title.replaceChildren(h('b', '', name), h('span', '', sub));
      title.classList.toggle('on', name !== null);
    },
    // Cartelito sobre la bandera, en píxeles; null = no se ve.
    tag(p: { x: number; y: number; text: string } | null): void {
      tag.style.display = p ? '' : 'none';
      if (!p) return;
      tag.textContent = p.text;
      tag.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-100%)`;
    },
    setMap(m: HoleMap, pinAt: { x: number; z: number }): void {
      map = m;
      pin2 = pinAt;
      [mini.width, mini.height] = [m.w * 2, m.h * 2];
    },
    drawMap(b: { x: number; z: number }, target: { x: number; z: number } | null): void {
      if (!map || !pin2) return;
      const g = mini.getContext('2d')!;
      const at = (p: { x: number; z: number }): [number, number] => [(p.x - map!.x0) * 2, (p.z - map!.z0) * 2];
      g.clearRect(0, 0, mini.width, mini.height);
      g.drawImage(map.canvas, 0, 0, mini.width, mini.height);
      const k = mini.height / 200; // tamaños en px de pantalla aproximados
      const [bx, by] = at(b);
      const [px, py] = at(pin2);
      if (target) {
        const [tx, ty] = at(target);
        g.strokeStyle = '#0e1012';
        g.lineWidth = 1.6 * k;
        g.beginPath();
        g.moveTo(bx, by);
        g.lineTo(tx, ty);
        g.stroke();
        g.beginPath();
        g.arc(tx, ty, 4.5 * k, 0, 7);
        g.stroke();
      }
      const disc = (x: number, y: number, r: number, c: string): void => {
        g.fillStyle = c;
        g.strokeStyle = '#0e1012';
        g.lineWidth = 1.2 * k;
        g.beginPath();
        g.arc(x, y, r * k, 0, 7);
        g.fill();
        g.stroke();
      };
      disc(px, py, 3.6, '#d8413a');
      disc(bx, by, 3.6, '#ffffff');
    },
  };
}
export type GolfHud = ReturnType<typeof createHud>;
