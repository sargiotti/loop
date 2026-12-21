// Identidad de la interfaz (U-01): colores, tipografía y piezas comunes de todas las pantallas.
// La referencia es la pantalla de carga: tinta, crema, naranja, trama de puntos y títulos inclinados.
// Los textos que llegan de la red entran siempre como texto (textContent), nunca como HTML.
import displayFont from '@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic.woff2?url';
import textFont from '@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2?url';

const CSS = `
@font-face{font-family:Loop;font-style:italic;font-weight:800;font-display:swap;src:url("${displayFont}") format("woff2")}
@font-face{font-family:Loop;font-style:normal;font-weight:600;font-display:swap;src:url("${textFont}") format("woff2")}
:root{--ink:#14110f;--cream:#f3e9d8;--orange:#ff8a2a;--amber:#ffb15e;--red:#d8372a;--dark:#2b2926;--grey:#4a4540;
  --font:Loop,"Barlow Condensed","Arial Narrow",Impact,system-ui,sans-serif;
  --dots:radial-gradient(#14110f 26%,transparent 29%) 0 0/14px 14px;
  --sl:env(safe-area-inset-left,0px);--sr:env(safe-area-inset-right,0px);--st:env(safe-area-inset-top,0px);--sb:env(safe-area-inset-bottom,0px)}
.ui,.ui *{box-sizing:border-box}
.ui{color:var(--cream);font:600 20px/1.25 var(--font);letter-spacing:.01em}
.ui h1,.ui h2,.ui h3,.ui p,.ui ul,.ui ol{margin:0;padding:0;list-style:none}
.ui-title{font:italic 800 clamp(26px,6.4vh,52px)/1 var(--font);text-transform:uppercase;letter-spacing:.01em;color:var(--cream);
  -webkit-text-stroke:.14em var(--ink);paint-order:stroke fill;text-shadow:.06em .07em 0 var(--ink)}
.ui-label{font:italic 800 17px/1.1 var(--font);text-transform:uppercase;letter-spacing:.05em;color:var(--amber)}
.ui-panel{position:relative;background:var(--dark);border:4px solid var(--ink);outline:2px solid var(--cream)}
.ui-err{color:#ffd9d2;background:var(--red);border:3px solid var(--ink);padding:4px 10px}
.ui-err:empty{display:none}

.ui-btn{position:relative;isolation:isolate;min-height:48px;padding:6px 24px;border:0;background:none;color:var(--ink);cursor:pointer;touch-action:manipulation;
  font:italic 800 23px/1.05 var(--font);text-transform:uppercase;letter-spacing:.02em;text-align:center;transition:transform .1s}
.ui-btn::before{content:"";position:absolute;inset:0;z-index:-1;transform:skewX(-10deg);border:3px solid var(--ink);background:var(--orange);box-shadow:4px 4px 0 var(--ink);transition:background .12s,box-shadow .1s}
.ui-btn.main::before{background:linear-gradient(#ffc987 0 34%,var(--orange) 34%)}
.ui-btn.alt{color:var(--cream)}
.ui-btn.alt::before{background:var(--dark);border-color:var(--cream);outline:3px solid var(--ink)}
.ui-btn.danger{color:#fff}
.ui-btn.danger::before{background:var(--red)}
.ui-btn .key{margin-left:.5em;padding:0 .35em;border:2px solid currentColor;font-size:.7em;vertical-align:.1em}
.touch .ui-btn .key{display:none}
@media(hover:hover){.ui-btn:not(:disabled):hover::before{background:var(--amber)}.ui-btn.alt:not(:disabled):hover::before{background:var(--grey)}.ui-btn.danger:not(:disabled):hover::before{background:#f04a3a}}
.ui-btn:focus{outline:none}
.ui-btn:focus-visible::before{outline:4px solid var(--cream);outline-offset:3px}
.ui-btn.alt:focus-visible::before{outline-color:var(--amber)}
.ui-btn:not(:disabled):active{transform:translate(4px,4px)}
.ui-btn:not(:disabled):active::before{box-shadow:0 0 0 var(--ink)}
.ui-btn:disabled{color:#b3aa9c;cursor:default}
.ui-btn:disabled::before{background:repeating-linear-gradient(115deg,var(--grey) 0 8px,var(--dark) 8px 16px);border-style:dashed;border-color:#8b8377;box-shadow:none}

.ui-icon{display:grid;place-items:center;flex:none;width:44px;height:44px;padding:0;border:3px solid var(--ink);outline:2px solid var(--cream);background:var(--dark);color:var(--cream);cursor:pointer;touch-action:manipulation}
.ui-icon svg{width:26px;height:26px;display:block}
.ui-icon:focus-visible{outline:4px solid var(--amber)}
.ui-icon:active{background:var(--orange);color:var(--ink)}
@media(hover:hover){.ui-icon:hover{background:var(--grey)}}

.ui-field{display:block}
.ui-field .ui-label{display:block;margin-bottom:5px}
.ui-input{display:block;width:100%;height:48px;padding:0 14px;border:3px solid var(--ink);outline:2px solid var(--cream);border-radius:0;background:var(--cream);color:var(--ink);font:600 22px var(--font)}
.ui-input::placeholder{color:#7b7164}
.ui-input:focus{outline:4px solid var(--orange)}

.ui-seg{display:flex;min-width:0;margin:0;padding:0;border:3px solid var(--ink);outline:2px solid var(--cream);background:var(--dark)}
.ui-seg label{position:relative;flex:1 1 auto;display:block;cursor:pointer;touch-action:manipulation}
.ui-seg label+label{border-left:3px solid var(--ink)}
.ui-seg input,.ui-card input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.ui-seg span{display:flex;align-items:center;justify-content:center;min-height:44px;padding:0 12px;text-align:center;font:600 19px/1.05 var(--font);transition:background .12s}
.ui-seg input:checked+span{background:var(--orange);color:var(--ink);font-weight:800;font-style:italic;box-shadow:inset 0 -6px 0 var(--ink),inset 0 -8px 0 #ffc987}
.ui-seg:has(input:focus-visible){outline:4px solid var(--cream);outline-offset:2px}
@media(hover:hover){.ui-seg input:not(:checked):hover+span{background:var(--grey)}}

.ui-step{display:inline-flex;align-items:center;gap:8px}
.ui-step output{min-width:46px;text-align:center;font:italic 800 34px/1 var(--font)}
.ui-step .ui-icon{font:800 30px/1 var(--font)}
.ui-step .ui-icon:disabled{color:#8b8377;border-style:dashed;outline-color:#8b8377;background:var(--dark);cursor:default}

.ui-range{flex:1;min-width:0;width:100%;height:44px;margin:0;background:none;accent-color:var(--orange);cursor:pointer;touch-action:none;-webkit-appearance:none;appearance:none}
.ui-range::-webkit-slider-runnable-track{height:14px;border:3px solid var(--ink);outline:2px solid var(--cream);background:linear-gradient(var(--orange) 0 0) 0/var(--v,50%) 100% no-repeat var(--grey)}
.ui-range::-moz-range-track{height:10px;border:3px solid var(--ink);outline:2px solid var(--cream);background:var(--grey)}
.ui-range::-moz-range-progress{height:10px;background:var(--orange)}
.ui-range::-webkit-slider-thumb{-webkit-appearance:none;width:20px;height:32px;margin-top:-12px;border:3px solid var(--ink);background:var(--cream);transform:skewX(-10deg)}
.ui-range::-moz-range-thumb{width:14px;height:26px;border:3px solid var(--ink);border-radius:0;background:var(--cream)}
.ui-range:focus-visible{outline:3px solid var(--amber);outline-offset:-2px}

dialog.ui{margin:auto;padding:0;border:0;background:none;color:var(--cream);max-width:none;max-height:none;overflow:visible;user-select:none;-webkit-user-select:none}
dialog.ui::backdrop{background:radial-gradient(rgba(20,17,15,.5) 26%,transparent 29%) 0 0/14px 14px,rgba(20,17,15,.66)}
.ui-dialog{display:flex;flex-direction:column;gap:16px;width:min(460px,calc(100vw - 24px - var(--sl) - var(--sr)));max-height:calc(100dvh - 16px);padding:20px 26px 24px;overflow:auto;overscroll-behavior:contain;touch-action:pan-y}
.ui-row{display:flex;flex-wrap:wrap;gap:12px 18px}
.ui-row>.ui-btn{flex:1 1 auto}
@media(max-height:480px){.ui{font-size:18px}.ui-label{font-size:15px}.ui-btn{font-size:21px;min-height:46px;padding:4px 18px}.ui-seg span{font-size:17px;padding:0 9px}.ui-dialog{gap:9px;padding:10px 18px 14px}.ui-input{height:44px}}
.pause-btn{position:fixed;left:16px;bottom:16px;z-index:16}
.touch .pause-btn{left:auto;bottom:auto;top:calc(8px + var(--st));right:calc(10px + var(--sr))}
html:not(.racing) .lil-gui.autoPlace{display:none}
@media(prefers-reduced-motion:reduce){.ui *,.ui *::before,.ui *::after{transition:none!important;animation-duration:.01ms!important;animation-iteration-count:1!important}}
`;

let installed = false;
export function installTheme(): void {
  if (installed) return;
  installed = true;
  addCss(CSS);
}
export function addCss(css: string): void {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
}

export const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
export const cssColor = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids); // los strings entran como texto
  return e;
}

export type ButtonKind = 'main' | 'alt' | 'danger';
export function button(label: string, kind: ButtonKind, onClick: () => void): HTMLButtonElement {
  const b = h('button', `ui-btn ${kind}`, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

// Íconos propios de trazo grueso. El SVG es fijo: no lleva datos de nadie.
const line = (d: string, w = 2.6): string => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="square"/>`;
const SPEAKER = '<path d="M2 9v6h4l6 5V4L6 9z" fill="currentColor"/>';
export const ICONS = {
  soundOn: SPEAKER + line('M15.5 9.2a4 4 0 0 1 0 5.6M18.4 6.4a8 8 0 0 1 0 11.2', 2.4),
  soundOff: SPEAKER + line('M16 9.5l5 5M21 9.5l-5 5', 2.4),
  settings: line('M3 6h9M18 6h3M3 12h3M12 12h9M3 18h10M19 18h2', 2.6) + '<path d="M12.5 3h5v6h-5zM6 9h5v6H6zM13.5 15h5v6h-5z" fill="currentColor"/>',
  back: line('M14.5 4.5 7 12l7.5 7.5', 3.4),
  pause: '<path d="M7 4h4l-1.6 16h-4zM15 4h4l-1.6 16h-4z" fill="currentColor"/>',
  rotate: '<path d="M9 3h9v18H9z" fill="none" stroke="currentColor" stroke-width="2.2"/>' + line('M12.5 18h2', 2) + line('M5.5 7A9 9 0 0 0 5 16.5M2.6 14.2 5 17l2.6-2.2', 2),
};
export type IconName = keyof typeof ICONS;
export const svgIcon = (name: IconName): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
export function iconButton(name: IconName, label: string, onClick: () => void): HTMLButtonElement {
  const b = h('button', 'ui-icon');
  b.type = 'button';
  b.innerHTML = svgIcon(name);
  b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', onClick);
  return b;
}

let groupId = 0;
// Opciones excluyentes: radios de verdad (flechas, Tab y lector de pantalla), con otra cara.
export function segmented<T extends string>(label: string, options: readonly (readonly [T, string])[], value: T, onPick: (v: T) => void): HTMLElement {
  const box = h('div', 'ui-seg');
  box.setAttribute('role', 'radiogroup');
  box.setAttribute('aria-label', label);
  const name = `ui-seg-${++groupId}`;
  for (const [v, text] of options) box.append(h('label', '', radio(name, v === value, () => onPick(v)), h('span', '', text)));
  return box;
}
export function radio(name: string, checked: boolean, onPick: () => void): HTMLInputElement {
  const r = h('input');
  r.type = 'radio';
  r.name = name;
  r.checked = checked;
  r.addEventListener('change', () => r.checked && onPick());
  return r;
}

// Cantidad con - y +. `max` puede cambiar mientras se ve.
export function stepper(label: string, less: string, more: string, get: () => number, set: (v: number) => void, max: () => number): { el: HTMLElement; draw(): void } {
  const out = h('output');
  const step = (d: number): void => {
    set(Math.max(0, Math.min(max(), get() + d)));
    draw();
  };
  const mk = (sign: string, name: string, d: number): HTMLButtonElement => {
    const b = h('button', 'ui-icon', sign);
    b.type = 'button';
    b.setAttribute('aria-label', name);
    b.addEventListener('click', () => step(d));
    return b;
  };
  const minus = mk('−', less, -1);
  const plus = mk('+', more, 1);
  const el = h('div', 'ui-step', minus, out, plus);
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', label);
  function draw(): void {
    out.textContent = String(get());
    // El que se apaga no puede quedarse con el foco: se perdería la navegación con teclado.
    if (get() <= 0 && document.activeElement === minus) plus.focus();
    if (get() >= max() && document.activeElement === plus) minus.focus();
    minus.disabled = get() <= 0;
    plus.disabled = get() >= max();
  }
  draw();
  return { el, draw };
}

// ---- volver con Escape ---------------------------------------------------------------------------------------
// Una sola pila: Escape llama a lo que esté más arriba (diálogo, ajustes, pantalla o Carrera).
const backs: (() => void)[] = [];
let listening = false;
export function onBack(f: () => void): () => void {
  if (!listening) {
    listening = true;
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape' || e.isComposing || backs.length === 0) return;
      e.preventDefault(); // el <dialog> no se cierra por su cuenta
      if (!e.repeat) backs[backs.length - 1]();
    });
  }
  const entry = (): void => f();
  backs.push(entry);
  return () => {
    const i = backs.indexOf(entry);
    if (i >= 0) backs.splice(i, 1);
  };
}

// Diálogo modal: el navegador encierra el foco, lo devuelve al cerrar y apaga lo de atrás.
export interface Modal {
  readonly el: HTMLDialogElement;
  readonly isOpen: boolean;
  open(focus?: HTMLElement | null): void;
  close(): void;
}
export function createModal(root: HTMLElement, cls: string, onEscape: (() => void) | null): Modal {
  installTheme();
  const el = h('dialog', `ui ${cls}`);
  root.appendChild(el);
  let drop: (() => void) | null = null;
  // "Atrás" de Android llega como `cancel`.
  el.addEventListener('cancel', (e) => {
    if (e.target !== el) return;
    e.preventDefault();
    if (drop) onEscape?.();
  });
  // Una tecla que ya venía apretada (Derrape con Espacio) no aprieta el botón que recibe el foco.
  el.addEventListener('keydown', (e) => {
    if (e.repeat && (e.code === 'Space' || e.code === 'Enter')) e.preventDefault();
  });
  return {
    el,
    get isOpen() {
      return drop !== null;
    },
    open(focus): void {
      if (drop) return;
      drop = onBack(() => onEscape?.());
      el.showModal();
      focus?.focus({ preventScroll: true });
    },
    close(): void {
      if (!drop) return;
      drop();
      drop = null;
      el.close();
    },
  };
}

// Pregunta corta. Escape o `no` cancelan.
export function confirmDialog(root: HTMLElement, opts: { title: string; text?: string; yes: string; no: string; onYes: () => void }): () => void {
  const done = (): void => {
    if (!modal.isOpen) return;
    modal.close();
    modal.el.remove();
  };
  const modal = createModal(root, 'ui-ask', done);
  const no = button(opts.no, 'alt', done);
  const yes = button(opts.yes, 'danger', () => {
    done();
    opts.onYes();
  });
  modal.el.setAttribute('aria-label', opts.title);
  const box = h('div', 'ui-panel ui-dialog', h('h2', 'ui-title', opts.title));
  if (opts.text) box.append(h('p', '', opts.text));
  box.append(h('div', 'ui-row', no, yes));
  modal.el.append(box);
  modal.open(no);
  return done;
}
