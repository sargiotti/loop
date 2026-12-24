// Carga breve entre Hoyos: el cartel de la Pista, el nombre del Hoyo, sus datos y un consejo.
import { t } from '../../ui/strings';
import type { StringKey } from '../../ui/strings';
import { addCss, h } from '../../ui/theme';
import type { Course } from '../courses';
import { poster } from './poster';
import { golfStyle } from './style';

const CSS = `
.gl{position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;gap:clamp(24px,7vw,96px);padding:calc(12px + var(--st)) calc(20px + var(--sr)) calc(12px + var(--sb)) calc(20px + var(--sl));background:linear-gradient(#4fb0ea,#a9def4 55%,#e6f8f4);transition:opacity .4s;overflow:hidden}
.gl.hide{opacity:0;pointer-events:none}
.gl>svg{position:absolute;fill:#fff;opacity:.9}
.gl .gp{width:min(350px,38vw,58vh);margin-top:6vh;transform:rotate(-3deg)}
.gl-text{position:relative;width:min(430px,46vw)}
.gl-text p{font-size:clamp(17px,3.4vmin,24px)}
.gl-text h1{font-size:clamp(38px,10.5vmin,80px);margin:.02em 0 .18em;line-height:1}
.gl-chips{display:flex;flex-wrap:wrap;gap:8px;min-height:34px}
.gl-text p.gl-tip{margin-top:clamp(12px,4vh,32px);font-size:clamp(16px,2.7vmin,20px);line-height:1.35;min-height:2.7em}
.gl-bar{margin-top:clamp(10px,2.6vh,22px);height:16px;width:min(300px,100%);padding:3px;border-radius:7px;background:var(--paper)}
.gl-bar i{display:block;height:100%;border-radius:4px;background:var(--blue);transform-origin:0 50%;transform:scaleX(0);transition:transform .2s ease-out}
@media(orientation:portrait) and (max-width:700px){.gl{flex-direction:column;gap:22px}.gl .gp{width:min(60vw,36vh);margin-top:7vh}.gl-text{width:min(340px,86vw)}}
`;
const CLOUD = (style: string): string => `<svg viewBox="0 0 128 60" style="${style}" aria-hidden="true"><path d="M22 56a18 18 0 0 1 4-36a28 28 0 0 1 50-8a22 22 0 0 1 32 16a14 14 0 0 1 2 28z"/></svg>`;
const TIPS: StringKey[] = ['golfTip1', 'golfTip2', 'golfTip3', 'golfTip4', 'golfTip5'];

export function createHoleLoading(root: HTMLElement) {
  golfStyle();
  addCss(CSS);
  const top = h('p');
  const name = h('h1');
  const chips = h('div', 'gl-chips');
  const tip = h('p', 'gl-tip');
  const fill = h('i');
  const bar = h('div', 'gl-bar', fill);
  bar.setAttribute('role', 'progressbar');
  const text = h('div', 'gl-text', top, name, chips, tip, bar);
  const el = h('div', 'gf gl hide');
  let turn = 0;
  root.append(el);
  return {
    show(course: Course, note: string, over: string, title: string): void {
      el.innerHTML = CLOUD('left:5%;top:8%;width:15%') + CLOUD('right:6%;top:6%;width:19%') + CLOUD('right:3%;top:62%;width:11%') + CLOUD('left:2%;bottom:7%;width:13%');
      el.append(poster(course, note), text);
      el.style.background = course.sky ?? '';
      top.textContent = over;
      name.textContent = title;
      chips.replaceChildren();
      tip.textContent = t(TIPS[turn++ % TIPS.length]);
      fill.style.transform = 'scaleX(0)';
      bar.setAttribute('aria-label', t('golfLoading'));
      el.classList.remove('hide');
    },
    chips(items: string[]): void {
      chips.replaceChildren(...items.map((x) => h('span', 'gf-chip', x)));
    },
    progress(k: number): void {
      fill.style.transform = `scaleX(${k.toFixed(3)})`;
    },
    hide(): void {
      fill.style.transform = 'scaleX(1)';
      el.classList.add('hide');
    },
  };
}
