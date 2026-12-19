// Ítems: Cajas de Ítems, sorteo, ruleta y uso (H4-01). Sin three ni DOM, determinista.
import type { KartState } from './kart';
import type { Track } from './track';

export type ItemKind = 'nitro' | 'bolt' | 'oil';
export const ITEM_KINDS: ItemKind[] = ['nitro', 'bolt', 'oil'];

// Valores ajustables en vivo desde el panel (como kartConfig).
export interface ItemConfig {
  nitroTime: number; // s de Nitro
  nitroSpeed: number; // m/s sobre maxSpeed (más que el Mini-turbo)
  boxCooldown: number; // s que la caja queda apagada
  rollTime: number; // s de ruleta antes de tener el Ítem
}
export const defaultItemConfig: Readonly<ItemConfig> = { nitroTime: 2, nitroSpeed: 14, boxCooldown: 3, rollTime: 1 };
export const itemConfig: ItemConfig = { ...defaultItemConfig };

export const BOX_ROWS = [0.25, 0.55, 0.85]; // fracción del largo de la Pista
export const BOXES_PER_ROW = 4;
export const BOX_COUNT = BOX_ROWS.length * BOXES_PER_ROW;
export const BOX_RADIUS = 1.2; // m de contacto

export interface ItemBox {
  x: number;
  z: number;
  cooldown: number; // s hasta volver a estar activa (0 = activa)
}

// Objeto de Ítem suelto en la Pista (Perno, Aceite en H4-02). Hoy la lista queda vacía.
export interface ItemObject {
  kind: ItemKind;
  x: number;
  z: number;
  heading: number;
  owner: number; // índice del Corredor que lo lanzó
  life: number; // s restantes
}

// Estado de Ítem de un Corredor.
export interface KartItem {
  item: ItemKind | null;
  roll: number; // s de ruleta restantes (> 0: todavía no se puede usar)
  pending: ItemKind | null; // lo sorteado, se revela al terminar la ruleta (no viaja por red)
  held: boolean; // el botón estaba apretado en el paso anterior (flanco de subida)
}

export function createKartItem(): KartItem {
  return { item: null, roll: 0, pending: null, held: false };
}

export function createBoxes(track: Track): ItemBox[] {
  const boxes: ItemBox[] = [];
  const n = track.samples.length;
  const spacing = track.width / BOXES_PER_ROW;
  for (const frac of BOX_ROWS) {
    const sm = track.samples[Math.round(frac * n) % n];
    for (let j = 0; j < BOXES_PER_ROW; j++) {
      const lateral = (j - (BOXES_PER_ROW - 1) / 2) * spacing; // + = izquierda (normal = (tz, -tx))
      boxes.push({ x: sm.x + sm.tz * lateral, z: sm.z - sm.tx * lateral, cooldown: 0 });
    }
  }
  return boxes;
}

// mulberry32: avanza `rng.s` y devuelve [0, 1).
export function nextRandom(rng: { s: number }): number {
  rng.s = (rng.s + 0x6d2b79f5) >>> 0;
  let t = rng.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Pesos por posición en Carrera (0 = primero). H4-02 los reparte entre más Ítems.
export function itemWeights(_position: number, _count: number): Record<ItemKind, number> {
  return { nitro: 1, bolt: 0, oil: 0 };
}

export function drawItem(rng: { s: number }, position: number, count: number): ItemKind {
  const w = itemWeights(position, count);
  const total = ITEM_KINDS.reduce((a, k) => a + w[k], 0);
  let r = nextRandom(rng) * total;
  for (const k of ITEM_KINDS) {
    if (r < w[k]) return k;
    r -= w[k];
  }
  return 'nitro';
}

// Efecto de usar el Ítem. Perno y Aceite llegan en H4-02.
export function useItem(kart: KartState, ki: KartItem): void {
  if (ki.item === 'nitro') {
    kart.boostTimeLeft = Math.max(kart.boostTimeLeft, itemConfig.nitroTime);
    kart.boostExtra = Math.max(kart.boostExtra, itemConfig.nitroSpeed);
  }
  ki.item = null;
}

// Un paso de Ítems para todos los karts (solo con la Carrera en marcha). `positions[i]` = puesto 0-based.
export function stepItems(
  karts: KartState[],
  kartItems: KartItem[],
  boxes: ItemBox[],
  inputs: { item: boolean }[],
  free: boolean[],
  positions: number[],
  rng: { s: number },
  dt: number,
): void {
  for (const b of boxes) b.cooldown = Math.max(0, b.cooldown - dt);
  karts.forEach((kart, i) => {
    const ki = kartItems[i];
    if (ki.roll > 0) {
      ki.roll = Math.max(0, ki.roll - dt);
      if (ki.roll === 0) {
        ki.item = ki.pending;
        ki.pending = null;
      }
    }
    const pressed = free[i] && inputs[i].item && !ki.held;
    ki.held = free[i] && inputs[i].item;
    if (pressed && ki.item !== null && ki.roll === 0) useItem(kart, ki);
    if (!free[i]) return;
    for (const b of boxes) {
      if (b.cooldown > 0 || Math.hypot(kart.x - b.x, kart.z - b.z) > BOX_RADIUS) continue;
      b.cooldown = itemConfig.boxCooldown;
      if (ki.item === null && ki.roll === 0) {
        ki.pending = drawItem(rng, positions[i], karts.length);
        ki.roll = itemConfig.rollTime;
      }
    }
  });
}
