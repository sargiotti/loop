// Íconos de los Ítems (U-02): SVG con tinta, los mismos en el HUD y en el botón del celular.
import { ITEM_KINDS } from '../sim/items';
import type { ItemKind } from '../sim/items';
import { h } from './theme';

const INK = '#14110f';
const ink = `stroke="${INK}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"`;
const SVG: Record<ItemKind, string> = {
  // Tubo de Nitro con su llama.
  nitro:
    `<g transform="rotate(32 24 24)"><path d="M24 1c5 5 7 8 5 13H19c-2-4 1-6 5-13z" fill="#ff8a2a" ${ink}/><path d="M20 12h8v6h-8z" fill="#d9cdb9" ${ink}/>` +
    `<path d="M14 24q0-7 7-7h6q7 0 7 7v16q0 5-5 5H19q-5 0-5-5z" fill="#3f9bff" ${ink}/><path d="M14 28h20v8H14z" fill="#f3e9d8" ${ink}/><path d="M19 21v3" stroke="#d6ecff" stroke-width="3" stroke-linecap="round"/></g>`,
  // Tuerca hexagonal verde.
  bolt:
    `<path d="M24 3l18 10.5v21L24 45 6 34.5v-21z" fill="#3fae5a" ${ink}/><path d="M24 3l18 10.5-6 4L24 11l-12 6.5-6-4z" fill="#8fe0a0" ${ink}/><circle cx="24" cy="25" r="8.5" fill="#2b2926" ${ink}/>`,
  // Lata de Aceite volcada, con su charco.
  oil:
    `<path d="M3 39q1-6 11-6h21q10 0 10 6t-12 6H14Q2 45 3 39z" fill="#4b3a66" stroke="#f3e9d8" stroke-width="2"/><path d="M14 39h9" stroke="#b9a4e0" stroke-width="3" stroke-linecap="round"/>` +
    `<g transform="rotate(-24 26 20)"><path d="M12 8h24v22H12z" fill="#f4c20d" ${ink}/><path d="M12 13h24M12 25h24" fill="none" ${ink}/><path d="M12 10L4 6l-1 5 9 6z" fill="#d9cdb9" ${ink}/><path d="M24 15q4 4 0 7q-4-3 0-7z" fill="${INK}"/></g>`,
};

// Los tres íconos ya puestos; se muestra uno (o ninguno). Solo escribe en el DOM si cambia.
export function createItemIcon(parent: HTMLElement): (kind: ItemKind | null) => void {
  const els = {} as Record<ItemKind, HTMLElement>;
  for (const k of ITEM_KINDS) {
    const e = h('span', 'item-icon');
    e.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true">${SVG[k]}</svg>`;
    e.style.display = 'none';
    parent.append(e);
    els[k] = e;
  }
  let shown: ItemKind | null = null;
  return (kind) => {
    if (kind === shown) return;
    if (shown) els[shown].style.display = 'none';
    if (kind) els[kind].style.display = '';
    shown = kind;
  };
}
