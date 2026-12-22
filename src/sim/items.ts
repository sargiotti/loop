// Ítems: Cajas de Ítems, sorteo, ruleta y uso (H4-01). Sin three ni DOM, determinista.
import type { KartState } from './kart';
import type { Track } from './track';
import { nutWallMargin, queryTrack } from './track';

export type ItemKind = 'nitro' | 'bolt' | 'oil';
export const ITEM_KINDS: ItemKind[] = ['nitro', 'bolt', 'oil'];

// Valores ajustables en vivo desde el panel (como kartConfig).
export interface ItemConfig {
  nitroTime: number; // s de Nitro
  nitroSpeed: number; // m/s sobre maxSpeed (más que el Mini-turbo)
  boxCooldown: number; // s que la caja queda apagada
  rollTime: number; // s de ruleta antes de tener el Ítem
  spinTime: number; // s de Trompo
  spinImmune: number; // s de inmunidad tras un Trompo
  spinDrag: number; // 1/s: fricción extra durante el Trompo
  nutSpeed: number; // m/s de la Tuerca (más la velocidad del kart)
  oilLife: number; // s que dura una mancha de Aceite
  weightsFirst: Record<ItemKind, number>; // sorteo del 1.º (la suma no tiene que dar 1)
  weightsLast: Record<ItemKind, number>; // sorteo del último
}
export const defaultItemConfig: Readonly<ItemConfig> = {
  nitroTime: 2,
  nitroSpeed: 9.8, // era 14
  boxCooldown: 3,
  rollTime: 1,
  spinTime: 0.8, // era 1.2
  spinImmune: 1.2, // era 0.8: entre los dos siguen siendo 2 s
  spinDrag: 0.6, // era 3: dejaba el kart casi parado y lo largo era volver a acelerar (3,4 s perdidos; ahora 1,6)
  nutSpeed: 31.5, // era 45
  oilLife: 20,
  weightsFirst: { nitro: 0.1, bolt: 0.3, oil: 0.6 },
  weightsLast: { nitro: 0.5, bolt: 0.4, oil: 0.1 },
};
export const itemConfig: ItemConfig = { ...defaultItemConfig };

export const NUT_SPAWN = 2; // m delante del kart
export const NUT_HIT_RADIUS = 1.0; // m
export const NUT_MAX_BOUNCES = 5;
export const NUT_HEIGHT = 0.5; // m sobre el suelo
export const NUT_LIFE = 8; // s
export const OIL_BEHIND = 2.5; // m detrás del kart
export const OIL_RADIUS = 1.4; // m
export const MAX_OILS = 10;
export const MAX_NUTS = 14; // con las manchas, 24 objetos como mucho (lo que viaja en el snap)
export const MAX_OBJECTS = MAX_OILS + MAX_NUTS;

export const BOX_ROWS = [0.25, 0.55, 0.85]; // fracción del largo de la Pista
export const BOXES_PER_ROW = 4;
export const BOX_COUNT = BOX_ROWS.length * BOXES_PER_ROW;
export const KART_LEVEL_GAP = 2; // m de diferencia de altura a partir de la que no hay contacto (puentes)
export const BOX_RADIUS = 1.2; // m de contacto
export const MAX_BOXES = 30; // tope de Cajas por Pista (cabe en la máscara de bits del snap)
const BOX_LEVEL_TOL = 3; // m de diferencia de altura a la que todavía se toma la Caja

export interface ItemBox {
  x: number;
  y: number;
  z: number;
  cooldown: number; // s hasta volver a estar activa (0 = activa)
}

// Objeto de Ítem suelto en la Pista: Tuerca ('bolt') o mancha de Aceite ('oil').
export interface ItemObject {
  kind: ItemKind;
  x: number;
  z: number;
  heading: number; // dirección de vuelo de la Tuerca
  owner: number; // índice del Corredor que lo lanzó
  life: number; // s restantes
  speed: number; // m/s de la Tuerca (0 en el Aceite)
  bounces: number; // rebotes de la Tuerca hasta ahora
  id: number; // incremental por Carrera (determinista): identifica el objeto en el render
  y?: number; // altura del suelo donde está (por defecto 0)
  branch?: number; // rama de la Pista y muestra: hint para consultar el suelo
  index?: number;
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
  if (track.itemSpots) return track.itemSpots.slice(0, MAX_BOXES).map((p) => ({ x: p.x, y: p.y, z: p.z, cooldown: 0 }));
  const boxes: ItemBox[] = [];
  const n = track.samples.length;
  const spacing = track.width / BOXES_PER_ROW;
  for (const frac of BOX_ROWS) {
    const sm = track.samples[Math.round(frac * n) % n];
    for (let j = 0; j < BOXES_PER_ROW; j++) {
      const lateral = (j - (BOXES_PER_ROW - 1) / 2) * spacing; // + = izquierda (normal = (tz, -tx))
      boxes.push({ x: sm.x + sm.tz * lateral, y: sm.y, z: sm.z - sm.tx * lateral, cooldown: 0 });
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

// Pesos por posición en Carrera (0 = primero): interpola entre la tabla del 1.º y la del último.
export function itemWeights(position: number, count: number): Record<ItemKind, number> {
  const u = count > 1 ? Math.max(0, Math.min(1, position / (count - 1))) : 0;
  const a = itemConfig.weightsFirst;
  const b = itemConfig.weightsLast;
  return { nitro: a.nitro + (b.nitro - a.nitro) * u, bolt: a.bolt + (b.bolt - a.bolt) * u, oil: a.oil + (b.oil - a.oil) * u };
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

// Trompo: false si el kart ya está girando, es inmune o está reapareciendo.
export function applySpin(kart: KartState): boolean {
  if (kart.spinTime > 0 || kart.spinImmune > 0 || kart.respawnTime > 0) return false;
  kart.spinTime = itemConfig.spinTime;
  kart.spinImmune = 0;
  return true;
}

// Quita el objeto más viejo (el primero de la lista) de ese tipo si ya hay `max`.
function capKind(objects: ItemObject[], kind: ItemKind, max: number): void {
  let n = objects.reduce((a, o) => a + (o.kind === kind ? 1 : 0), 0);
  while (n >= max) {
    objects.splice(objects.findIndex((o) => o.kind === kind), 1);
    n--;
  }
}

// Efecto de usar el Ítem.
export function useItem(kart: KartState, ki: KartItem, owner: number, objects: ItemObject[], ids: { n: number }): void {
  const fx = Math.sin(kart.heading);
  const fz = Math.cos(kart.heading);
  if (ki.item === 'nitro') {
    kart.boostTimeLeft = Math.max(kart.boostTimeLeft, itemConfig.nitroTime);
    kart.boostExtra = Math.max(kart.boostExtra, itemConfig.nitroSpeed);
  } else if (ki.item === 'bolt') {
    capKind(objects, 'bolt', MAX_NUTS);
    const vf = Math.max(0, kart.vx * fx + kart.vz * fz);
    objects.push({
      kind: 'bolt', x: kart.x + fx * NUT_SPAWN, z: kart.z + fz * NUT_SPAWN, heading: kart.heading,
      owner, life: NUT_LIFE, speed: itemConfig.nutSpeed + vf, bounces: 0, id: ids.n++, y: kart.y + NUT_HEIGHT, branch: kart.branch, index: kart.trackHint,
    });
  } else if (ki.item === 'oil') {
    capKind(objects, 'oil', MAX_OILS);
    objects.push({
      kind: 'oil', x: kart.x - fx * OIL_BEHIND, z: kart.z - fz * OIL_BEHIND, heading: kart.heading,
      owner, life: itemConfig.oilLife, speed: 0, bounces: 0, id: ids.n++, y: kart.y, branch: kart.branch, index: kart.trackHint,
    });
  }
  ki.item = null;
}

// Distancia de un punto al segmento a->b.
function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const u = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  return Math.hypot(px - (ax + dx * u), pz - (az + dz * u));
}

// Un paso de las Tuercas y las manchas: vuelo, rebote en la pared, golpes y vencimiento.
function stepObjects(karts: KartState[], objects: ItemObject[], track: Track, dt: number): void {
  for (let n = objects.length - 1; n >= 0; n--) {
    const o = objects[n];
    o.life -= dt;
    let gone = o.life <= 0;
    if (!gone && o.kind === 'bolt') {
      const ox = o.x;
      const oz = o.z;
      o.x += Math.sin(o.heading) * o.speed * dt;
      o.z += Math.cos(o.heading) * o.speed * dt;
      const q = o.index === undefined ? queryTrack(track, o.x, o.z) : queryTrack(track, o.x, o.z, o.index, o.branch ?? 0, o.y);
      o.branch = q.branch;
      o.index = q.index;
      o.y = q.y + NUT_HEIGHT; // la Tuerca va siempre a la misma altura sobre la Pista
      const limit = q.w / 2 + nutWallMargin(track);
      if (Math.abs(q.lateral) > limit) {
        const sm = track.branches[q.branch].samples[q.index];
        const nx = sm.tz; // normal izquierda
        const nz = -sm.tx;
        const sign = q.lateral > 0 ? 1 : -1;
        const push = (Math.abs(q.lateral) - limit) * sign;
        o.x -= nx * push;
        o.z -= nz * push;
        const vx = Math.sin(o.heading);
        const vz = Math.cos(o.heading);
        const vn = vx * nx + vz * nz;
        if (vn * sign > 0) {
          o.heading = Math.atan2(vx - 2 * vn * nx, vz - 2 * vn * nz);
          o.bounces++;
          if (o.bounces >= NUT_MAX_BOUNCES) gone = true;
        }
      }
      if (!gone) {
        for (let i = 0; i < karts.length; i++) {
          const k = karts[i];
          if (i === o.owner && o.bounces === 0) continue;
          if (k.spinTime > 0 || k.spinImmune > 0 || k.respawnTime > 0 || Math.abs(k.y - (o.y ?? 0)) > KART_LEVEL_GAP) continue;
          if (distToSegment(k.x, k.z, ox, oz, o.x, o.z) < NUT_HIT_RADIUS) {
            applySpin(k);
            gone = true;
            break;
          }
        }
      }
    } else if (!gone && o.kind === 'oil') {
      for (const k of karts) {
        if (Math.hypot(k.x - o.x, k.z - o.z) < OIL_RADIUS && Math.abs(k.y - (o.y ?? 0)) <= KART_LEVEL_GAP && applySpin(k)) {
          gone = true;
          break;
        }
      }
    }
    if (gone) objects.splice(n, 1);
  }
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
  objects: ItemObject[],
  ids: { n: number },
  track: Track,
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
    const pressing = free[i] && inputs[i].item && kart.spinTime <= 0; // en Trompo no hay control
    const pressed = pressing && !ki.held;
    ki.held = pressing;
    if (pressed && ki.item !== null && ki.roll === 0) {
      const oil = ki.item === 'oil';
      useItem(kart, ki, i, objects, ids);
      const o = objects[objects.length - 1];
      if (oil && o) {
        // La mancha cae al suelo, aunque se tire en un salto; sobre un foso se pierde.
        const q = queryTrack(track, o.x, o.z, o.index, o.branch, o.y);
        if (q.hole) objects.pop();
        else Object.assign(o, { y: q.y, branch: q.branch, index: q.index });
      }
    }
    if (!free[i]) return;
    for (const b of boxes) {
      if (b.cooldown > 0 || Math.hypot(kart.x - b.x, kart.z - b.z) > BOX_RADIUS || Math.abs(kart.y - b.y) > BOX_LEVEL_TOL) continue;
      b.cooldown = itemConfig.boxCooldown;
      if (ki.item === null && ki.roll === 0) {
        ki.pending = drawItem(rng, positions[i], karts.length);
        ki.roll = itemConfig.rollTime;
      }
    }
  });
  stepObjects(karts, objects, track, dt);
}
