// El logo de Loop: lo usan el inicio y el menú de karts.
import { t } from './strings';
import { addCss, h } from './theme';

const CSS = `
h1.logo{display:flex;align-items:center;font:italic 800 clamp(70px,20vh,170px)/.8 var(--font);color:var(--cream);text-transform:uppercase;margin:0 0 .12em}
.logo b{font-weight:800}
.logo svg{height:.8em;margin:0 .02em 0 .03em;overflow:visible}
`;
let ready = false;

// Las dos O del logo son una Pista en ocho.
export function logo(): HTMLElement {
  const LOOP = 'M59 43C48 22 40 18 32 18a25 25 0 0 0 0 50C40 68 48 64 59 43S78 18 86 18a25 25 0 0 1 0 50C78 68 70 64 59 43z';
  const ring = (color: string, width: number, extra = ''): string => `<path d="${LOOP}" stroke="${color}" stroke-width="${width}" ${extra}/>`;
  if (!ready) addCss(CSS);
  ready = true;
  const el = h('h1', 'logo');
  el.setAttribute('aria-label', t('title'));
  el.innerHTML =
    '<b aria-hidden="true">L</b><svg viewBox="0 0 118 86" aria-hidden="true"><g fill="none" stroke-linejoin="round" transform="skewX(-9) translate(9 0)">' +
    ring('#f5f2ec', 18) + ring('#3fd6c0', 4, 'stroke-dasharray="8 7"') +
    '</g></svg><b aria-hidden="true">P</b>';
  return el;
}
