import type { CharacterId } from '../characters';
import type { ItemKind } from '../sim/items';
import type { KartFrame } from './scene';

// Gestos del Personaje (V-01): suelta una mano del volante un momento y, con su objeto característico (rider-props), señala a
// un rival, saluda al que pasa o festeja un truco. También acompaña al Ítem que tira, con la mano vacía. Sale solo de los
// KartFrame, así que un Invitado ve lo mismo.
export type ActKind = 'point' | 'throw' | 'toss' | 'pump' | 'wave' | 'cheer';

// Lo que recibe el esqueleto (rider-rig). `hand`: m desde el hombro (derecha, arriba, atrás) para un brazo de 0,5 m.
export interface RiderAct {
  side: 1 | -1; // + = brazo derecho
  w: number; // 0 = mano en el volante, 1 = en el gesto
  hand: [number, number, number];
  look: number; // rad que gira la cabeza (+ = izquierda)
  prop: number; // 0..1: cuánto asoma su objeto en el puño
  aim: number; // 0..1: hacia el rival (1) o para arriba (0)
  swing: number; // m/s de la mano hacia la derecha
}

export const actConfig = {
  rise: 0.2, // s de la mano del volante al gesto
  fall: 0.32, // s de vuelta
  spring: 17, // rad/s: con cuánta fuerza la mano sigue al gesto
  damping: 0.72, // < 1: se pasa apenas y vuelve, que es lo que le da vida
  waveRest: 5, // s mínimos entre dos saludos
  pointRest: 9, // s mínimos entre dos veces que señala al de adelante
  passedRest: 4, // s, ídem si lo acaban de pasar
  pointNear: 16, // m: a un rival más cerca que esto lo señala
  passNear: 6, // m a los costados para que cuente como adelantamiento
};
const TIME: Record<ActKind, number> = { point: 1.05, throw: 0.42, toss: 0.5, pump: 0.6, wave: 1, cheer: 0.2 };
const WITH_PROP: ReadonlySet<ActKind> = new Set(['point', 'wave', 'cheer']);
const ON_USE: Record<ItemKind, ActKind> = { bolt: 'throw', oil: 'toss', nitro: 'pump' };
// Cada uno con su ritmo: Luis no tiene apuro, El Cangrejo va acelerado.
const TEMPO: Partial<Record<CharacterId, number>> = { nona: 0.88, dealer: 0.78, salaryman: 0.9, sergio: 0.92, cangrejo: 1.2, 'miss-turbo': 1.1 };

// Adónde va la mano a los `t` s del gesto. `right` y `ahead`: dirección del rival vista desde el kart (0, 0 = sin rival).
export function actHand(kind: ActKind, t: number, side: number, right: number, ahead: number, out: [number, number, number]): void {
  const set = (x: number, y: number, z: number): void => {
    out[0] = x;
    out[1] = y;
    out[2] = z;
  };
  if (kind === 'point') {
    const jab = 1 + 0.12 * Math.sin(t * 13); // dos toquecitos hacia el rival
    set((side * 0.32 + right * 0.18) * jab, 0.27, -0.26 * ahead * jab);
  } else if (kind === 'throw') t < 0.1 ? set(side * 0.28, 0.36, 0.12) : set(side * 0.16, 0.14, -0.44);
  else if (kind === 'toss') t < 0.1 ? set(side * 0.3, 0.26, -0.1) : set(side * 0.4, 0.06, 0.24);
  else if (kind === 'pump') set(side * 0.22, t < 0.2 ? 0.22 : 0.42, -0.14);
  else if (kind === 'wave') {
    const a = 0.42 * Math.sin(t * 15);
    set(side * (0.26 + 0.24 * Math.sin(a)), 0.4 * Math.cos(a), 0);
  } else set(side * 0.22, 0.43, -0.04);
}

interface Rider {
  kind: ActKind | null;
  t: number;
  u: number; // 0..1 lineal de la mano; `w` lo suaviza
  target: number; // rival (-1: ninguno)
  item: ItemKind | null; // en el frame anterior
  tricked: boolean;
  waveIn: number; // s hasta poder volver a saludar
  pointIn: number;
  vel: [number, number, number, number]; // de la mano y de la cabeza
  act: RiderAct;
}

const MAX_LOOK = 1.05; // rad
const goal: [number, number, number] = [0, 0, 0];
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

export function createRiderActs() {
  const riders: Rider[] = [];
  let gaps: number[] = []; // [i * n + j]: m que j le saca a i a lo largo de i (NaN: sin dato)
  let count = 0;

  const start = (r: Rider, kind: ActKind, target: number, side: 1 | -1): void => {
    r.kind = kind;
    r.t = 0;
    r.target = target;
    if (r.u < 0.05) {
      r.u = 0;
      r.act.side = side;
      r.vel.fill(0);
      actHand(kind, 0, side, 0, 0, r.act.hand);
      r.act.look = 0;
    }
  };

  return {
    clear(): void {
      riders.length = 0;
      count = 0;
    },
    act: (i: number): RiderAct | undefined => riders[i]?.act,
    update(frames: readonly KartFrame[], who: readonly (CharacterId | null)[], dt: number): void {
      const n = frames.length;
      if (count !== n) {
        count = n;
        gaps = new Array<number>(n * n).fill(NaN);
      }
      if (dt <= 0) return;
      frames.forEach((f, i) => {
        const r = (riders[i] ??= {
          kind: null, t: 0, u: 0, target: -1, item: f.item, tricked: false, waveIn: 0, pointIn: 2, vel: [0, 0, 0, 0],
          act: { side: 1, w: 0, hand: [0, 0, 0], look: 0, prop: 0, aim: 0, swing: 0 },
        });
        const face = f.heading + f.driftSlide;
        const [s, c] = [Math.sin(face), Math.cos(face)];
        r.waveIn = Math.max(0, r.waveIn - dt);
        r.pointIn = Math.max(0, r.pointIn - dt);

        // Vecinos: a quién acaba de pasar y quién va adelante, cerca.
        let passed = -1;
        let passer = -1;
        let rival = -1;
        let best = actConfig.pointNear;
        for (let j = 0; j < n; j++) {
          const g = frames[j];
          if (j === i) continue;
          const [dx, dz] = [g.x - f.x, g.z - f.z];
          const ahead = dx * s + dz * c;
          const right = dz * s - dx * c;
          const before = gaps[i * n + j];
          const level = Math.abs(g.y - f.y) < 2 && !g.respawning;
          gaps[i * n + j] = level && Math.abs(right) < actConfig.passNear ? ahead : NaN;
          if (before > 0 && before < 4 && gaps[i * n + j] <= 0 && f.speed > 8) passed = j;
          if (before < 0 && before > -4 && gaps[i * n + j] >= 0 && f.speed > 8) passer = j;
          const d = Math.hypot(dx, dz);
          if (level && ahead > 2 && d < best) {
            best = d;
            rival = j;
          }
        }
        const sideOf = (j: number): 1 | -1 => (j >= 0 && (frames[j].z - f.z) * s - (frames[j].x - f.x) * c < -0.8 ? -1 : 1);

        const used = f.item === null && r.item !== null ? r.item : null;
        const calm = !f.drifting && !f.airborne && r.kind === null;
        if (f.spinning || f.respawning) r.kind = null; // las dos manos al volante
        else if (used) start(r, ON_USE[used], -1, 1);
        else if (f.trick !== 0) {
          if (!r.tricked) start(r, 'cheer', -1, f.trick > 0 ? 1 : -1);
          else if (r.kind === 'cheer') r.t = 0; // arriba mientras dura la pirueta
        } else if (calm && passed >= 0 && r.waveIn === 0) {
          start(r, 'wave', passed, sideOf(passed));
          r.waveIn = actConfig.waveRest;
        } else if (calm && passer >= 0 && r.pointIn < actConfig.pointRest - actConfig.passedRest) {
          start(r, 'point', passer, sideOf(passer)); // «¡eh, vos!»
          r.pointIn = actConfig.pointRest;
        } else if (calm && rival >= 0 && r.pointIn === 0 && Math.abs(f.steer) < 0.5) {
          start(r, 'point', rival, sideOf(rival));
          r.pointIn = actConfig.pointRest;
        }
        r.tricked = f.trick !== 0;
        r.item = f.item;

        const a = r.act;
        const tempo = TEMPO[who[i] ?? 'brian'] ?? 1;
        if (r.kind) {
          r.t += dt * tempo;
          if (r.t > TIME[r.kind]) r.kind = null;
        }
        const ease = 1 - Math.exp(-9 * tempo * dt);
        if (r.kind) {
          a.prop += ((WITH_PROP.has(r.kind) ? 1 : 0) - a.prop) * ease;
          a.aim += ((r.kind === 'cheer' ? 0 : 1) - a.aim) * ease;
        }
        const quick = r.kind === 'throw' || r.kind === 'toss' ? 1.6 : 1;
        r.u = clamp(r.u + (r.kind ? (dt * tempo * quick) / actConfig.rise : -(dt * tempo) / actConfig.fall), 0, 1);
        a.w = r.u * r.u * r.u * (r.u * (r.u * 6 - 15) + 10);
        if (r.u === 0) {
          a.prop = a.aim = a.swing = 0;
          return;
        }

        // La mano y la cabeza siguen al gesto con un resorte: llegan con envión y se acomodan.
        let look = 0;
        if (r.kind) {
          let [right, ahead] = [0, 0];
          const g = r.kind === 'point' || r.kind === 'wave' ? frames[r.target] : undefined;
          if (g) {
            const [dx, dz] = [g.x - f.x, g.z - f.z];
            const d = Math.hypot(dx, dz) || 1;
            ahead = (dx * s + dz * c) / d;
            right = (dz * s - dx * c) / d;
            look = clamp(Math.atan2(-right, ahead), -MAX_LOOK, MAX_LOOK);
          }
          actHand(r.kind, r.t, a.side, right, ahead, goal);
        }
        let left = Math.min(dt, 0.05);
        while (left > 1e-6) {
          const h = Math.min(1 / 120, left);
          left -= h;
          const om = actConfig.spring * tempo * quick;
          for (let k = 0; k < 4; k++) {
            const x = k < 3 ? a.hand[k] : a.look;
            const to = k < 3 ? goal[k] : look;
            if (k < 3 && !r.kind) continue; // volviendo al volante la mano solo se acerca al aro
            const om2 = k < 3 ? om : om * 0.6;
            r.vel[k] += (om2 * om2 * (to - x) - 2 * actConfig.damping * om2 * r.vel[k]) * h;
            if (k < 3) a.hand[k] = x + r.vel[k] * h;
            else a.look = x + r.vel[k] * h;
          }
        }
        a.swing = r.kind ? r.vel[0] : a.swing * (1 - ease);
      });
    },
  };
}
