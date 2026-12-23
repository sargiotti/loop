// Carga breve entre Hoyos: nombre, par, yardas y el Hoyo visto de arriba mientras se arma.
import { t } from '../../ui/strings';
import { addCss, h, installTheme } from '../../ui/theme';
import type { HoleMap } from './map';

const CSS = `
.gl{position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:space-between;gap:6vw;padding:0 9vw;background:var(--ink);color:var(--cream);transition:opacity .4s;font-family:var(--font)}
.gl.hide{opacity:0;pointer-events:none}
.gl-text{flex:1;min-width:0}
.gl-text p{margin:0;color:var(--mute);font:600 clamp(18px,3.6vh,28px)/1.2 var(--font);letter-spacing:.06em;text-transform:uppercase}
.gl-text h1{margin:.06em 0 .12em;font:italic 800 clamp(48px,min(17vh,10vw),136px)/.95 var(--font);text-transform:uppercase}
.gl-bar{margin-top:clamp(14px,4vh,36px);height:8px;border-radius:4px;background:var(--grey);overflow:hidden;max-width:520px}
.gl-bar i{display:block;height:100%;border-radius:4px;background:var(--cream);transform-origin:0 50%;transform:scaleX(0);transition:transform .2s ease-out}
.gl canvas{height:min(74vh,620px);max-width:34vw;object-fit:contain;opacity:0;transition:opacity .35s}
.gl canvas.on{opacity:1}
`;
export function createHoleLoading(root: HTMLElement) {
  installTheme();
  addCss(CSS);
  const course = h('p');
  const name = h('h1');
  const info = h('p');
  const fill = h('i');
  const bar = h('div', 'gl-bar', fill);
  bar.setAttribute('role', 'progressbar');
  const canvas = h('canvas');
  const el = h('div', 'gl', h('div', 'gl-text', course, name, info, bar), canvas);
  root.append(el);
  return {
    show(top: string, title: string, sub: string): void {
      course.textContent = top;
      name.textContent = title;
      info.textContent = sub;
      canvas.classList.remove('on');
      fill.style.transform = 'scaleX(0)';
      bar.setAttribute('aria-label', t('golfLoading'));
      el.classList.remove('hide');
    },
    map(m: HoleMap): void {
      [canvas.width, canvas.height] = [m.w, m.h];
      canvas.getContext('2d')!.drawImage(m.canvas, 0, 0);
      canvas.classList.add('on');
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
