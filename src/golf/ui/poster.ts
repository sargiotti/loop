// El cartel que representa a cada Pista de golf: mismo marco para todas, cambian el dibujo y el nombre.
import { t } from '../../ui/strings';
import { addCss, h } from '../../ui/theme';
import type { Course } from '../courses';

// El dibujo trae el adorno de arriba, que asoma del marco: por eso sube un 21 %.
const CSS = `
.gp{display:block;position:relative;flex:none;container-type:inline-size;border-radius:14px;background:var(--back);box-shadow:inset 0 0 0 4px #fff,0 0 0 1px rgba(84,66,92,.08),var(--sh);color:var(--plum);text-align:center}
.gp img{display:block;width:100%;height:auto;aspect-ratio:5/6;margin-top:-21.1%;-webkit-user-drag:none}
button.gp{padding:0;border:0;font:inherit;cursor:pointer}button.gp:focus-visible{outline:4px solid var(--blue);outline-offset:3px}
.gp-in{display:flex;flex-direction:column;align-items:center;padding:0 4% 5%}
.gp-in b{font:800 max(16px,10.4cqw)/1.15 var(--gf);white-space:nowrap}
.gp-in b.long{font-size:max(13px,8.7cqw);line-height:1.38}
.gp-in span{font:700 max(13px,6cqw)/1.25 var(--gf);color:var(--soft)}
.gp-in .soon{margin-top:2%;padding:.15em 1em;border-radius:7px;background:rgba(84,66,92,.1)}
.gp-stars{display:flex;gap:.12em;font-size:max(15px,7cqw);line-height:1}.gp-stars svg{width:1em;height:1em;display:block}
`;
const STAR = (on: boolean): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.4l-5.9 3.3 1.3-6.6L2.5 9.5l6.6-.8z" fill="${on ? '#ffc23d' : '#dcd3e0'}" stroke="${on ? '#54425c' : '#c3b6c9'}" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
let ready = false;

// `pick`: el cartel se puede tocar para elegir esa Pista.
export function poster(c: Course, note: string | null, pick?: () => void): HTMLElement {
  if (!ready) addCss(CSS);
  ready = true;
  const img = h('img');
  img.src = c.img;
  img.alt = '';
  img.width = 540;
  img.height = 648;
  const stars = h('div', 'gp-stars');
  stars.innerHTML = [1, 2, 3, 4, 5].map((i) => STAR(i <= c.stars)).join('');
  stars.setAttribute('role', 'img');
  stars.setAttribute('aria-label', `${t('golfDifficulty')} ${c.stars}/5`);
  const el = h(pick ? 'button' : 'div', 'gp', img, h('div', 'gp-in', h('b', t(c.name).length > 16 ? 'long' : '', t(c.name)), ...(note === null ? [h('span', 'soon', t('golfSoon'))] : [stars, h('span', '', note)])));
  if (pick) {
    (el as HTMLButtonElement).type = 'button';
    el.addEventListener('click', pick);
  }
  el.style.setProperty('--back', c.back);
  return el;
}
