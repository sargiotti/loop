// El cartel de la Clavada: letras gordas dibujadas a mano, en arco, que entran saltando de a una.
// Cada letra es un trazo; el borde, el filo claro, el color y el brillo son el mismo trazo cada vez más fino.
const LETTERS: [path: string, width: number][] = [
  ['M27 100C28 74 28 46 27 26M-3 35C-9 6 18-1 42 0C90 1 92 61 50 63C43 63 38 62 34 60', 82], // la P con rulo a la izquierda
  ['M5 100C14 72 26 24 42 6C52-4 62 0 67 16C74 42 82 74 88 100M28 69C44 63 60 63 74 68', 93],
  ['M9 100C10 70 10 40 9 14C9-1 21-4 29 9C42 32 56 62 68 86C76 101 88 98 88 82C89 54 88 26 87 1', 96],
  ['M84 22C70-6 12-8 7 48C2 108 84 116 87 66C87 55 74 55 54 59', 92],
  ['M7 2C6 36 22 56 44 53C62 50 76 32 83 1C84 42 74 88 40 100C25 105 13 98 14 87', 88],
  ['M5 100C14 72 26 24 42 6C52-4 62 0 67 16C74 44 78 78 92 95C104 108 124 102 122 85M28 69C44 63 60 63 74 68', 118], // la última A se va en otro rulo
];
const GAP = 37;
const TALL = 13; // cuánto crecen las puntas de la palabra contra el medio, en %
const STARS: [x: number, y: number, size: number][] = [[38, 30, 20], [222, 2, 13], [596, 8, 15], [770, 42, 21], [692, 200, 12], [122, 206, 14]];

const total = LETTERS.reduce((a, [, w]) => a + w + GAP, -GAP);
let x = 0;
const letters = LETTERS.map(([d, w], i) => {
  const at = x + w / 2;
  x += w + GAP;
  const s = (at / total) * 2 - 1; // de -1 a 1 a lo largo de la palabra
  const line = (width: number, stroke: string, more = ''): string => `<path d="${d}" stroke="${stroke}" stroke-width="${width}"${more}/>`;
  return `<g transform="translate(${(at - total / 2 + 400).toFixed(1)} ${(100 + 40 * s * s).toFixed(1)}) rotate(${(s * 11).toFixed(1)}) scale(${(1 + (TALL / 100) * s * s).toFixed(3)})"><g class="l" style="--i:${i}"><g transform="translate(${-w / 2} -50)">${
    line(56, '#12206b', ' transform="translate(0 7)"') + line(54, '#1c2f8f') + line(38, '#f2fdff') + line(30, 'url(#pgy)') + line(7, 'url(#pgs)', ' transform="translate(-4 -6)"')
  }</g></g></g>`;
}).join('');
const stars = STARS.map(([a, b, r], i) => {
  const q = (r * 0.16).toFixed(1);
  return `<g transform="translate(${a} ${b})"><path class="s" style="--i:${i}" d="M0-${r}Q${q}-${q} ${r} 0Q${q} ${q} 0 ${r}Q-${q} ${q}-${r} 0Q-${q}-${q} 0-${r}Z"/></g>`;
}).join('');

const SECONDS = 1.6;
export const pangyaCss = `
.gh-pangya{position:absolute;left:50%;top:15%;width:min(80vw,92vh,650px);transform:translateX(-50%);visibility:hidden}
.gh-pangya svg{display:block;width:100%;overflow:visible}
.gh-pangya path{fill:none;stroke-linecap:round;stroke-linejoin:round}.gh-pangya .s{fill:#fffbe0;stroke:#1c2f8f;stroke-width:4;paint-order:stroke}
.gh-pangya.on{visibility:visible;animation:ghpgy ${SECONDS}s linear both}
.gh-pangya.on .l{animation:ghpgyl .42s cubic-bezier(.3,.7,.4,1) calc(var(--i) * 38ms) both}
.gh-pangya.on .s{animation:ghpgys .62s ease-out calc(.3s + var(--i) * 70ms) both}
@keyframes ghpgy{0%,84%{opacity:1;transform:translate(-50%,0)}100%{opacity:0;transform:translate(-50%,-9%);visibility:hidden}}
@keyframes ghpgyl{0%{opacity:0;transform:translateY(46px) scale(.3) rotate(-16deg)}45%{opacity:1;transform:translateY(-12px) scale(1.2) rotate(5deg)}72%{transform:translateY(3px) scale(.95) rotate(-1deg)}100%{opacity:1;transform:none}}
@keyframes ghpgys{0%{opacity:0;transform:scale(0) rotate(-40deg)}45%{opacity:1;transform:scale(1.15)}100%{opacity:0;transform:scale(.4) rotate(30deg)}}
@media(orientation:portrait){.gh-pangya{top:24%}} /* debajo del viento */
@media(prefers-reduced-motion:reduce){.gh-pangya.on .l,.gh-pangya.on .s{animation:none}}
`;
export const pangyaSvg = `<svg viewBox="0 0 800 230" aria-hidden="true"><defs><linearGradient id="pgy" gradientUnits="userSpaceOnUse" x1="0" y1="-14" x2="0" y2="114"><stop offset="0" stop-color="#d8fbff"/><stop offset=".42" stop-color="#6fe0fb"/><stop offset=".58" stop-color="#35b4f5"/><stop offset="1" stop-color="#1f6fe6"/></linearGradient><linearGradient id="pgs" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="74"><stop offset=".3" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>${letters}${stars}</svg>`;
