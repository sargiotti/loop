// Controles táctiles: palanca de dirección (mitad izquierda) y botones (mitad derecha). Multitouch por pointerId.
import type { KartInput } from '../sim/kart';
import type { ItemKind } from '../sim/items';
import { createItemIcon } from '../ui/item-icons';
import { onLangChange, t } from '../ui/strings';
import { addCss, h, installTheme, svgIcon } from '../ui/theme';

// ---- lógica pura (probada sin DOM) -------------------------------------------------------------------------

export const STICK_DEADZONE = 0.1;

// Arrastre horizontal `dx` (px) con la palanca de radio `radius` -> -1..1 con zona muerta; + = hacia la derecha.
export function stickValue(dx: number, radius: number, dead = STICK_DEADZONE): number {
  const n = Math.max(-1, Math.min(1, dx / radius));
  const a = Math.abs(n);
  if (a < dead) return 0;
  return (Math.sign(n) * (a - dead)) / (1 - dead);
}

export type PadButton = 'accel' | 'brake' | 'drift' | 'item';
export interface Circle { cx: number; cy: number; r: number }
export type PadLayout = Record<PadButton, Circle>;

export const padScale = (h: number): number => Math.max(0.95, Math.min(h / 412, 1.5));

// Posiciones de los botones (px) para una pantalla w x h. Acelerar y Derrape se solapan un poco a propósito.
export function padLayout(w: number, h: number): PadLayout {
  const s = padScale(h);
  const m = 22 * s;
  const ra = 58 * s;
  const cx = w - m - ra;
  const cy = h - m - ra;
  return {
    accel: { cx, cy, r: ra },
    drift: { cx: cx - 96 * s, cy: cy - 30 * s, r: 44 * s },
    brake: { cx: cx - 172 * s, cy: cy + 8 * s, r: 37 * s },
    item: { cx: cx - 10 * s, cy: cy - 128 * s, r: 38 * s },
  };
}

// Botones bajo un punto. Acelerar y Derrape admiten un margen extra: en la franja donde se tocan se mantienen los dos.
export function buttonsAt(layout: PadLayout, x: number, y: number, s: number): Set<PadButton> {
  const out = new Set<PadButton>();
  (Object.keys(layout) as PadButton[]).forEach((b) => {
    const c = layout[b];
    const extra = (b === 'accel' || b === 'drift' ? 12 : 4) * s;
    if (Math.hypot(x - c.cx, y - c.cy) <= c.r + extra) out.add(b);
  });
  return out;
}

const STICKY: PadButton[] = ['accel', 'drift'];

// Un dedo que empezó sobre Acelerar o Derrape los conserva aunque se deslice al otro (o a cualquier lado).
export function pressedButtons(
  fingers: Iterable<{ sticky: Set<PadButton>; hits: Set<PadButton> }>,
): Set<PadButton> {
  const out = new Set<PadButton>();
  for (const f of fingers) {
    f.sticky.forEach((b) => out.add(b));
    f.hits.forEach((b) => out.add(b));
  }
  return out;
}

export const stickyOf = (hits: Set<PadButton>): Set<PadButton> => new Set(STICKY.filter((b) => hits.has(b)));

// Controles que aporta el pad. Sin controles táctiles activos (PC) no aporta nada: se acelera con el teclado.
export function padInput(on: boolean, auto: boolean, pressed: ReadonlySet<PadButton>, stick: number): KartInput {
  if (!on) return { throttle: 0, brake: 0, steer: 0, drift: false, item: false };
  const brake = pressed.has('brake');
  return {
    throttle: auto ? (brake ? 0 : 1) : pressed.has('accel') ? 1 : 0,
    brake: brake ? 1 : 0,
    steer: -stick, // arrastrar a la izquierda = +1 (igual que el teclado)
    drift: pressed.has('drift'),
    item: pressed.has('item'),
  };
}

// ---- activación --------------------------------------------------------------------------------------------

const AUTO_KEY = 'loop.autoAccel';
const hasDom = typeof window !== 'undefined';
let active = hasDom && (new URLSearchParams(location.search).has('touch') || (window.matchMedia?.('(pointer: coarse)').matches ?? false));
const activeListeners: (() => void)[] = [];
// Los estilos de la interfaz dependen de esta clase; puede llegar más tarde, con el primer toque.
const markTouch = (): void => void document.documentElement.classList.toggle('touch', active);
if (hasDom) markTouch();
if (hasDom) window.addEventListener(
  'pointerdown',
  (e) => {
    if (active || e.pointerType !== 'touch') return;
    active = true;
    markTouch();
    activeListeners.forEach((f) => f());
  },
  true,
);

export const touchEnabled = (): boolean => active;
export const getAutoAccel = (): boolean => (localStorage.getItem(AUTO_KEY) ?? '1') === '1';
export const setAutoAccel = (v: boolean): void => localStorage.setItem(AUTO_KEY, v ? '1' : '0');

// ---- DOM ---------------------------------------------------------------------------------------------------

const BTN_LABEL: Record<PadButton, () => string> = {
  accel: () => t('padAccel'),
  brake: () => t('padBrake'),
  drift: () => t('padDrift'),
  item: () => '',
};

const CSS = `
.pad{position:fixed;inset:0;z-index:10;pointer-events:none;display:none;touch-action:none;user-select:none;-webkit-user-select:none;font:italic 800 16px/1 var(--font);letter-spacing:.02em;color:var(--cream)}
.pad-btn{position:fixed;box-sizing:border-box;display:flex;align-items:center;justify-content:center;text-align:center;pointer-events:none;border:3px solid var(--cream);border-radius:50%;background:rgba(20,17,15,.5);box-shadow:inset 0 0 0 3px var(--ink);opacity:.86;-webkit-text-stroke:.14em var(--ink);paint-order:stroke fill}
.pad-btn.on{background:rgba(255,138,42,.8);border-color:var(--ink);box-shadow:inset 0 0 0 3px var(--amber)}
.pad-btn .item-icon{width:62%;height:62%}
.pad-btn.empty{opacity:.55}
.pad-btn.ready{opacity:1;border-color:var(--orange);background:rgba(43,41,38,.75)}
.pad-btn.ready.on{background:rgba(255,138,42,.8)}
.pad-stick,.pad-knob{position:fixed;border-radius:50%;pointer-events:none;display:none;box-sizing:content-box}
.pad-stick{border:3px solid var(--cream);background:rgba(20,17,15,.4);box-shadow:inset 0 0 0 3px var(--ink)}
.pad-knob{background:rgba(255,138,42,.85);border:3px solid var(--ink);box-shadow:inset 0 0 0 2px var(--amber)}
.rotate{position:fixed;inset:0;z-index:40;display:none;flex-direction:column;align-items:center;justify-content:center;gap:24px;padding:24px;text-align:center;background:var(--dots),var(--dark);touch-action:none}
.rotate .ui-title{font-size:44px}
.rotate-icon{padding:16px;background:var(--orange);color:var(--ink);border:4px solid var(--ink);outline:2px solid var(--cream);transform:skewX(-8deg)}
.rotate-icon svg{display:block;width:88px;height:88px}
`;

export function createTouch(parent: HTMLElement) {
  const root = document.createElement('div');
  root.className = 'pad';
  parent.appendChild(root);

  const stickZone = document.createElement('div');
  stickZone.style.cssText = 'position:absolute;left:0;top:25%;width:50%;bottom:0;pointer-events:auto;touch-action:none;';
  const btnZone = document.createElement('div');
  btnZone.style.cssText = 'position:absolute;right:0;top:25%;width:50%;bottom:0;pointer-events:auto;touch-action:none;';
  const stickBase = document.createElement('div');
  const stickKnob = document.createElement('div');
  stickBase.className = 'pad-stick';
  stickKnob.className = 'pad-knob';
  root.append(stickZone, btnZone, stickBase, stickKnob);

  const btnEl = {} as Record<PadButton, HTMLDivElement>;
  (Object.keys(BTN_LABEL) as PadButton[]).forEach((b) => {
    const d = document.createElement('div');
    d.className = `pad-btn${b === 'item' ? ' empty' : ''}`;
    d.textContent = BTN_LABEL[b]();
    root.appendChild(d);
    btnEl[b] = d;
  });

  let layout = padLayout(window.innerWidth, window.innerHeight);
  let s = padScale(window.innerHeight);
  const place = (): void => {
    layout = padLayout(window.innerWidth, window.innerHeight);
    s = padScale(window.innerHeight);
    (Object.keys(layout) as PadButton[]).forEach((b) => {
      const c = layout[b];
      const d = btnEl[b];
      d.style.left = `${c.cx - c.r}px`;
      d.style.top = `${c.cy - c.r}px`;
      d.style.width = d.style.height = `${c.r * 2}px`;
      d.style.fontSize = `${(b === 'accel' ? 20 : 13) * s}px`;
    });
  };
  place();

  // Dirección: palanca flotante.
  const STICK_R = 60;
  const stick = { id: -1, x0: 0, y0: 0, value: 0 };
  const knobSize = 48;
  const showStick = (x0: number, y0: number, x: number): void => {
    const r = STICK_R * s;
    Object.assign(stickBase.style, { display: 'block', left: `${x0 - r}px`, top: `${y0 - r}px`, width: `${r * 2}px`, height: `${r * 2}px` });
    const k = (knobSize * s) / 2;
    const kx = x0 + Math.max(-r, Math.min(r, x - x0));
    Object.assign(stickKnob.style, { display: 'block', left: `${kx - k}px`, top: `${y0 - k}px`, width: `${k * 2}px`, height: `${k * 2}px` });
  };
  stickZone.addEventListener('pointerdown', (e) => {
    if (stick.id !== -1) return;
    stickZone.setPointerCapture(e.pointerId);
    stick.id = e.pointerId;
    stick.x0 = e.clientX;
    stick.value = 0;
    stick.y0 = e.clientY;
    showStick(e.clientX, e.clientY, e.clientX);
  });
  stickZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stick.id) return;
    stick.value = stickValue(e.clientX - stick.x0, STICK_R * s);
    showStick(stick.x0, stick.y0, e.clientX);
  });
  const endStick = (e: PointerEvent): void => {
    if (e.pointerId !== stick.id) return;
    stick.id = -1;
    stick.value = 0;
    stickBase.style.display = stickKnob.style.display = 'none';
  };
  stickZone.addEventListener('pointerup', endStick);
  stickZone.addEventListener('pointercancel', endStick);

  // Botones: cada dedo recuerda qué botones tocó al empezar.
  const fingers = new Map<number, { sticky: Set<PadButton>; hits: Set<PadButton> }>();
  let pressed = new Set<PadButton>();
  const refresh = (): void => {
    pressed = pressedButtons(fingers.values());
    (Object.keys(btnEl) as PadButton[]).forEach((b) => {
      btnEl[b].classList.toggle('on', pressed.has(b));
    });
  };
  btnZone.addEventListener('pointerdown', (e) => {
    btnZone.setPointerCapture(e.pointerId);
    const hits = buttonsAt(layout, e.clientX, e.clientY, s);
    fingers.set(e.pointerId, { sticky: stickyOf(hits), hits });
    refresh();
  });
  btnZone.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    f.hits = buttonsAt(layout, e.clientX, e.clientY, s);
    refresh();
  });
  const endBtn = (e: PointerEvent): void => {
    if (fingers.delete(e.pointerId)) refresh();
  };
  btnZone.addEventListener('pointerup', endBtn);
  btnZone.addEventListener('pointercancel', endBtn);
  // Suelta todo: al perder el foco y al esconder los controles con un dedo encima.
  const release = (): void => {
    fingers.clear();
    stick.id = -1;
    stick.value = 0;
    stickBase.style.display = stickKnob.style.display = 'none';
    refresh();
  };
  window.addEventListener('blur', release);

  // Cartel de vertical.
  installTheme();
  addCss(CSS);
  const rotateIcon = h('div', 'rotate-icon');
  rotateIcon.innerHTML = svgIcon('rotate');
  const rotateText = h('p', 'ui-title');
  const rotate = h('div', 'ui rotate', rotateIcon, rotateText);
  parent.appendChild(rotate);

  const label = (): void => {
    rotateText.textContent = t('rotate');
    for (const b of ['accel', 'brake', 'drift'] as const) btnEl[b].textContent = BTN_LABEL[b]();
  };
  label();
  onLangChange(label);

  let gameOn = false;
  let raceOpen = false; // el cartel es solo para la Carrera: los menús también andan en vertical
  const sync = (): void => {
    const portrait = window.innerHeight > window.innerWidth;
    rotate.style.display = active && raceOpen && portrait ? 'flex' : 'none';
    root.style.display = active && gameOn && !portrait ? 'block' : 'none';
    place();
  };
  window.addEventListener('resize', sync);
  activeListeners.push(sync);
  sync();

  const itemEl = btnEl.item;
  const showItem = createItemIcon(itemEl);
  let itemClass = 'empty';
  return {
    // Entrada del kart (mismo formato que el teclado).
    read: (): KartInput => padInput(active, getAutoAccel(), pressed, stick.value),
    // El pad solo se muestra durante la Carrera (no en los resultados).
    setGameActive(on: boolean): void {
      if (gameOn === on) return;
      gameOn = on;
      if (!on) release();
      sync();
    },
    setRaceOpen(on: boolean): void {
      raceOpen = on;
      sync();
    },
    // Ítem en su botón (null: sin Ítem). `has`: listo para usar, terminó la ruleta.
    setItem(kind: ItemKind | null, has: boolean): void {
      showItem(kind);
      const cls = has ? 'ready' : kind ? 'rolling' : 'empty';
      if (cls === itemClass) return;
      itemEl.classList.replace(itemClass, cls);
      itemClass = cls;
    },
    requestFullscreen(): void {
      if (!active) return;
      void document.documentElement.requestFullscreen?.().catch(() => {});
      void (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape')?.catch(() => {});
    },
  };
}
