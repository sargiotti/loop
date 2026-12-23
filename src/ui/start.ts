// El inicio de Loop, partido en dos: karts o golf. Pesa poco: cada juego se descarga recién al elegirlo.
import homeImg from './img/home.webp';
import golfImg from '../golf/ui/img/club.webp';
import { gfButton, golfStyle } from '../golf/ui/style';
import { logo } from './logo';
import { t } from './strings';
import { addCss, button, h } from './theme';

// La orilla que separa las dos mitades, en una caja de 1 × 1: acostada (de arriba abajo) y parada (de lado a lado).
const EDGE = { wide: 'M.547 0C.5 .25 .516 .417 .478 .597C.453 .75 .469 .889 .437 1', tall: 'M0 .5C.25 .455 .42 .47 .6 .508C.78 .545 .9 .53 1 .49' };
const CSS = `
.st{position:fixed;inset:0;z-index:40;overflow:hidden;background:#2a2320}
.st section{position:absolute;inset:0;cursor:pointer}
.st-img{position:absolute;inset:0;background:center/cover no-repeat;transition:transform .6s cubic-bezier(.2,.7,.3,1)}
.st-k .st-img{right:42%;background-image:linear-gradient(90deg,rgba(14,16,18,.58),rgba(14,16,18,0) 75%),url("${homeImg}");background-position:62% 50%}
.st-g{clip-path:url(#st-wide)}
.st-g .st-img{left:8%;right:-8%;background-image:url("${golfImg}");background-position:100% 60%}
@media(hover:hover){.st section:hover .st-img{transform:scale(1.03)}}
.st-in{position:absolute}
.st-in>p{margin:2px 0 clamp(10px,2.4vh,18px);font-size:clamp(17px,2.9vmin,22px)}
.st-k .st-in{left:calc(5% + var(--sl));bottom:calc(8vh + var(--sb));color:var(--cream)}
.st-k h2{font:italic 800 clamp(54px,12.4vmin,92px)/.95 var(--font);text-transform:uppercase}
.st-g .st-in{left:56%;top:23vh;color:var(--plum)}
.st-g h2{font:800 clamp(50px,11vmin,80px)/1 var(--gf)}
.st-g .gf-btn{white-space:nowrap}
.st>svg.st-line{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;fill:none;stroke:#fffdf9;stroke-width:9px}
.st-line path{vector-effect:non-scaling-stroke}
.st .logo{position:absolute;left:50%;top:calc(3.5vh + var(--st));transform:translateX(-50%);margin:0;font-size:clamp(70px,17.5vmin,130px);pointer-events:none;filter:drop-shadow(0 3px 0 rgba(40,34,48,.55)) drop-shadow(0 8px 16px rgba(30,26,40,.4))}
.st .tall{display:none}
.st.busy{cursor:progress}.st.busy section{pointer-events:none}
@media(orientation:portrait) and (max-width:900px){
  .st .tall{display:inline}.st .wide{display:none}
  .st-k .st-img{inset:0 0 46%;background-image:linear-gradient(rgba(14,16,18,.25),rgba(14,16,18,.1) 40%,rgba(14,16,18,.86) 88%),url("${homeImg}")}
  .st-k .st-in{left:6vw;bottom:56vh}
  .st-g{clip-path:url(#st-tall)}
  .st-g .st-img{inset:44% 0 0;background-position:84% 50%}
  .st-g .st-in{left:6vw;top:56vh}
}
@media(prefers-reduced-motion:reduce){.st-img{transition:none}}
`;

export function showStart(root: HTMLElement, pick: (game: 'karts' | 'golf') => Promise<unknown>): void {
  golfStyle();
  addCss(CSS);
  const el = h('main', 'ui st');
  let picked = false;
  const half = (game: 'karts' | 'golf', cls: string, title: string, sub: string, go: HTMLButtonElement): HTMLElement => {
    const box = h('section', cls, h('div', 'st-img'), h('div', 'st-in', h('h2', '', title), h('p', '', sub), go));
    // Toda la mitad se toca; el botón está para verlo y para el teclado.
    box.addEventListener('click', () => {
      if (picked) return;
      picked = true;
      el.classList.add('busy');
      const label = go.lastChild!;
      const before = label.textContent;
      label.textContent = t('startLoading');
      pick(game).then(
        () => el.remove(),
        () => {
          // Sin red: se puede volver a intentar.
          label.textContent = before;
          el.classList.remove('busy');
          picked = false;
        },
      );
    });
    return box;
  };
  const karts = half('karts', 'st-k', t('startKarts'), t('startKartsSub'), button(t('startKartsGo'), 'main', () => {}));
  const golf = half('golf', 'st-g gf', t('startGolf'), t('startGolfSub'), gfButton(t('startGolfGo'), 'sun', () => {}, 'flag'));
  el.append(karts, golf);
  el.insertAdjacentHTML(
    'beforeend',
    `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><clipPath id="st-wide" clipPathUnits="objectBoundingBox"><path d="${EDGE.wide}H1V0Z"/></clipPath><clipPath id="st-tall" clipPathUnits="objectBoundingBox"><path d="${EDGE.tall}V1H0Z"/></clipPath></svg>
<svg class="st-line" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><path class="wide" d="${EDGE.wide}"/><path class="tall" d="${EDGE.tall}"/></svg>`,
  );
  el.append(logo());
  root.append(el);
}
