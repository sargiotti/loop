// El viento: reloj de borde blanco con la flecha hacia donde sopla (contra la mira) y una chapita con los metros por segundo.
import { t } from '../../ui/strings';
import { h } from '../../ui/theme';

const FACE = `<svg viewBox="-60 -60 120 120"><defs><radialGradient id="gwf" cy=".3"><stop offset="0" stop-color="#5a6fa6"/><stop offset="1" stop-color="#36406e"/></radialGradient></defs>
<circle r="54" cy="4" fill="#54425c" opacity=".2"/><circle r="54" fill="#fffdf9"/><circle r="45" fill="url(#gwf)"/>
<g stroke="#8c9ccb" stroke-width="3" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M0-40V${a % 90 ? -37 : -34}" transform="rotate(${a})"/>`).join('')}</g>
<g class="gw-arrow"><path d="M0-34 27 2H12V30H-12V2H-27Z" fill="#4aa3f0" stroke="#fffdf9" stroke-width="4.5" stroke-linejoin="round"/><path d="M0-32-25 1H-11V29H0Z" fill="#9bd2fb"/></g>
<circle class="gw-calm" r="9" fill="#9bd2fb" stroke="#fffdf9" stroke-width="4.5"/>
<g transform="translate(38 38)"><circle r="21" fill="#54425c" stroke="#fffdf9" stroke-width="4"/><text y="7" text-anchor="middle" fill="#fff"><tspan class="gw-n"></tspan><tspan font-size="14" dx="1">m</tspan></text></g></svg>`;

export function createWind() {
  const el = h('div', 'gw');
  el.setAttribute('role', 'img');
  el.innerHTML = FACE;
  const arrow = el.querySelector<SVGElement>('.gw-arrow')!;
  const calm = el.querySelector<SVGElement>('.gw-calm')!;
  const n = el.querySelector('.gw-n')!;
  return {
    el,
    set(speed: number, angle: number): void {
      arrow.style.transform = `rotate(${angle}rad)`;
      arrow.style.display = speed ? '' : 'none';
      calm.style.display = speed ? 'none' : '';
      n.textContent = String(speed);
      el.classList.toggle('long', !Number.isInteger(speed)); // con decimal, la letra se achica para entrar
      el.setAttribute('aria-label', `${t('golfWind')} ${speed} m/s`);
    },
  };
}
