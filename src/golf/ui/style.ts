// Lenguaje del golf (G-05): suave y acogedor, igual en todas las Pistas de golf. Blanco leche, tinta ciruela, un solo botón amarillo por pantalla.
// Los karts siguen con lo suyo (`ui/theme.ts`); de ahí salen el diálogo, `h` y la pila de "volver".
import boldFont from '@fontsource/baloo-2/files/baloo-2-latin-800-normal.woff2?url';
import textFont from '@fontsource/baloo-2/files/baloo-2-latin-700-normal.woff2?url';
import { addCss, h, installTheme } from '../../ui/theme';

const CSS = `
@font-face{font-family:Golf;font-weight:800;font-display:swap;src:url("${boldFont}") format("woff2")}
@font-face{font-family:Golf;font-weight:700;font-display:swap;src:url("${textFont}") format("woff2")}
.gf{--paper:#fffdf9;--plum:#54425c;--soft:#6d5a75;--edge:#e9e1ec;--blue:#3f93e4;--sun:#ffd166;--sun2:#eba936;--coral:#ff8f7a;--gf:Golf,"Trebuchet MS",system-ui,sans-serif;
  --sh:0 2px 0 rgba(84,66,92,.13),0 9px 20px rgba(84,66,92,.18);--p:clamp(10px,2.4vmin,20px);color:var(--plum);font:700 18px/1.2 var(--gf);letter-spacing:0}
.gf,.gf *{box-sizing:border-box}
.gf h1,.gf h2,.gf p{margin:0}
.gf h1{font:800 clamp(27px,6.6vmin,46px)/1.05 var(--gf)}.gf h2{font:800 clamp(23px,5vmin,34px)/1.05 var(--gf)}
.gf small{font-size:.8em;color:var(--soft)}
.gf-panel{background:var(--paper);border-radius:12px;box-shadow:var(--sh)}
.gf-btn{display:flex;align-items:center;justify-content:center;gap:12px;min-height:50px;padding:0 20px;border:0;border-radius:10px;background:var(--paper);box-shadow:var(--sh);color:var(--plum);font:700 20px/1.1 var(--gf);cursor:pointer;touch-action:manipulation;transition:transform .12s,box-shadow .12s}
.gf-btn i{display:grid;place-items:center;flex:none;width:34px;height:34px;margin-left:-8px;border-radius:8px;background:var(--c,#e4f1fb)}.gf-btn svg{width:22px;height:22px;display:block}
.gf-btn.sun{min-height:clamp(52px,9vmin,64px);padding:0 28px;background:var(--sun);box-shadow:0 4px 0 var(--sun2),0 11px 22px rgba(84,66,92,.2);font-weight:800;font-size:clamp(22px,4vmin,27px)}
.gf-btn.sun i{background:rgba(255,255,255,.6)}
.gf-btn.flat{box-shadow:inset 0 0 0 2px var(--edge)}
.gf-btn:active{transform:translateY(2px);box-shadow:0 1px 0 rgba(84,66,92,.2)}.gf-btn.sun:active{box-shadow:0 2px 0 var(--sun2)}.gf-btn.flat:active{box-shadow:inset 0 0 0 2px var(--soft)}
.gf-rnd{display:grid;place-items:center;flex:none;position:relative;width:48px;height:48px;padding:0;border:0;border-radius:10px;background:var(--paper);box-shadow:var(--sh);color:var(--plum);cursor:pointer;touch-action:manipulation}
.gf-rnd svg{width:25px;height:25px;display:block}.gf-rnd:active{transform:translateY(2px)}.gf-rnd[aria-pressed=true]{background:var(--sun)}
.gf-rnd kbd{position:absolute;right:-6px;bottom:-6px;min-width:20px;height:20px;border-radius:6px;background:var(--plum);color:#fff;font:700 13px/21px var(--gf);text-align:center}
@media(hover:hover){.gf-btn:hover,.gf-rnd:hover{background:#fff6e2}.gf-btn.sun:hover{background:#ffdb85}}
.gf button:focus{outline:none}.gf button:focus-visible{outline:3px solid var(--blue);outline-offset:3px}
.gf-dot{display:inline-block;flex:none;width:.95em;height:.95em;border-radius:50%;box-shadow:0 0 0 2px #fff,0 1px 4px rgba(84,66,92,.45)}
.gf-chip{display:inline-flex;align-items:center;gap:7px;min-height:34px;padding:0 12px;border-radius:9px;background:var(--paper);box-shadow:0 2px 0 rgba(84,66,92,.1),0 5px 12px rgba(84,66,92,.15);font:700 16px/1 var(--gf);white-space:nowrap}
dialog.gf-modal{width:fit-content;height:fit-content;max-width:none;max-height:none;padding:0;border:0;background:none;overflow:visible;color:var(--plum);margin:auto}
dialog.gf-modal::backdrop{background:rgba(226,246,250,.6);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.touch dialog.gf-modal::backdrop{background:rgba(226,246,250,.84);-webkit-backdrop-filter:none;backdrop-filter:none}
.gf .ui-range{--grey:#dfe6ee;--cream:var(--blue)}.gf .ui-range::-webkit-slider-runnable-track{height:10px;border-radius:5px}.gf .ui-range::-webkit-slider-thumb{width:26px;height:26px;margin-top:-8px;border-radius:8px;background:#fff;box-shadow:0 0 0 2px var(--edge),0 3px 7px rgba(84,66,92,.3)}
.gf .ui-range::-moz-range-track,.gf .ui-range::-moz-range-progress{height:10px;border-radius:5px}.gf .ui-range::-moz-range-thumb{width:26px;height:26px;border-radius:8px;background:#fff;box-shadow:0 0 0 2px var(--edge)}
dialog.gf-modal[open]{animation:gfin .22s ease-out}
@keyframes gfin{from{opacity:0;transform:translateY(12px)}}
@media(prefers-reduced-motion:reduce){dialog.gf-modal[open]{animation:none}.gf-btn,.gf-rnd{transition:none}}
`;
let installed = false;
export function golfStyle(): void {
  if (installed) return; // va una sola vez y primero: cada pantalla lo ajusta encima
  installed = true;
  installTheme();
  addCss(CSS);
}

const I = (d: string): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  flag: I('<path d="M6 21V4c4-2 7 2 12 0v8c-5 2-8-2-12 0" fill="#ff8f7a"/>'),
  map: I('<path d="M12 21s7-6.4 7-11.5A7 7 0 0 0 5 9.5C5 14.6 12 21 12 21z" fill="#a8d6f7"/><circle cx="12" cy="9.6" r="2.3" fill="#fff"/>'),
  card: I('<rect x="5" y="3.5" width="14" height="17" rx="2.5" fill="#bfe9c9"/><path d="M8.5 8.5h7M8.5 12.5h7M8.5 16.5h4"/>'),
  pause: I('<path d="M8.5 6v12M15.5 6v12" stroke-width="4"/>'),
  back: I('<path d="M14.5 5.5 8 12l6.5 6.5"/>'),
  next: I('<path d="M9.5 5.5 16 12l-6.5 6.5"/>'),
  eye: I('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" fill="#fff"/><circle cx="12" cy="12" r="3" fill="#3f93e4"/>'),
  top: I('<path d="M12 2.8v10.4M8.2 9.6l3.8 3.8 3.8-3.8"/><ellipse cx="12" cy="18.2" rx="8.5" ry="3" fill="#bfe9c9"/>'),
  again: I('<path d="M5 12a7 7 0 1 0 2.3-5.2M5 4v4h4"/>'),
  gear: I('<path d="M4 7h9M18 7h2M4 17h2M11 17h9"/><circle cx="15.5" cy="7" r="2.6" fill="#cfe9fb"/><circle cx="8.5" cy="17" r="2.6" fill="#cfe9fb"/>'),
  friends: I('<circle cx="8.5" cy="8" r="3.4" fill="#ffd166"/><circle cx="16.6" cy="9.4" r="2.7" fill="#bfe9c9"/><path d="M2.8 19.5c.3-3.6 2.4-5.6 5.7-5.6s5.4 2 5.7 5.6zM15.4 14.4c3.3-.5 5.5 1.3 5.8 4.9h-3.6"/>'),
  send: I('<path d="M12 15V4M7.8 8 12 3.8 16.2 8M5 12.5V20h14v-7.5"/>'),
  home: I('<path d="M4 11.5 12 4.5l8 7M6.5 10v9.5h11V10" fill="#ffe2cf"/>'),
};
// El color de cada Jugador en una Ronda con amigos, por lugar: se distinguen entre sí y contra el pasto, la arena y el mar.
export const SEAT_COLORS = ['#ff5d52', '#3d7bf0', '#ffc21f', '#9a55e0', '#ff9130', '#f569bd', '#0e8f88', '#6b4a3a'] as const;
export type GolfIcon = keyof typeof ICON;

export function gfButton(label: string, kind: '' | 'sun' | 'flat', onClick: () => void, icon?: GolfIcon, tint?: string): HTMLButtonElement {
  const b = h('button', `gf-btn ${kind}`);
  b.type = 'button';
  if (icon) {
    const i = h('i');
    i.innerHTML = ICON[icon];
    if (tint) i.style.setProperty('--c', tint);
    b.append(i);
  }
  b.append(label);
  b.addEventListener('click', onClick);
  return b;
}
export function seatDot(slot: number): HTMLElement {
  const i = h('i', 'gf-dot');
  i.style.background = SEAT_COLORS[slot % SEAT_COLORS.length];
  return i;
}
export function gfRound(icon: GolfIcon, label: string, onClick: () => void): HTMLButtonElement {
  const b = h('button', 'gf-rnd');
  b.type = 'button';
  b.innerHTML = ICON[icon];
  b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', onClick);
  return b;
}
