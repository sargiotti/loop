// Torneo: varias Carreras seguidas con Puntos. Puro: sin three ni DOM.
import { computePositions } from './race';
import type { Race } from './race';

export type RaceMode = 'single' | 'tournament';

export const tournamentConfig = {
  points: [15, 12, 10, 8, 6, 4, 2, 1], // por posición final (1.º..8.º)
};

export interface Tournament {
  tracks: string[]; // una Pista por Carrera
  raceIndex: number; // Carrera en curso (0-based)
  points: number[]; // total por slot
  gained: number[] | null; // Puntos de la última Carrera cerrada (null: la Carrera en curso aún no cerró)
  lastOrder: number[]; // slots en orden de llegada de la última Carrera
  grid: number[]; // grid[i] = lugar en la parrilla del slot i en la Carrera en curso
  done: boolean; // se cerró la última Carrera
}

export const pointsFor = (position: number): number => tournamentConfig.points[position] ?? 0;

export function createTournament(slots: readonly unknown[], tracks: string[]): Tournament {
  const n = slots.length;
  return {
    tracks: [...tracks],
    raceIndex: 0,
    points: Array(n).fill(0),
    gained: null,
    lastOrder: [],
    grid: Array.from({ length: n }, (_, i) => i),
    done: false,
  };
}

// Slots de mejor a peor: más Puntos; empate -> mejor posición en la última Carrera.
export function standingOrder(points: number[], lastOrder: number[]): number[] {
  const rank = (i: number): number => {
    const r = lastOrder.indexOf(i);
    return r < 0 ? Infinity : r;
  };
  return points.map((_, i) => i).sort((a, b) => points[b] - points[a] || rank(a) - rank(b) || a - b);
}

// Orden de llegada (slots, de 1.º a último) de una Carrera cerrada.
export function finishOrderOf(race: Race): number[] {
  return computePositions(race.racers).map((r) => race.racers.indexOf(r));
}

// Cierra la Carrera en curso. `finishOrder` = slots del 1.º al último (incluye a los que no terminaron).
export function finishRace(t: Tournament, finishOrder: number[]): void {
  if (t.gained || t.done) return;
  t.gained = t.points.map(() => 0);
  finishOrder.forEach((slot, pos) => {
    t.gained![slot] = pointsFor(pos);
    t.points[slot] += t.gained![slot];
  });
  t.lastOrder = [...finishOrder];
  t.done = t.raceIndex >= t.tracks.length - 1;
}

// Pasa a la Carrera siguiente: la parrilla es el orden inverso de la tabla.
export function nextRace(t: Tournament): void {
  if (!t.gained || t.done) return;
  const order = standingOrder(t.points, t.lastOrder);
  const n = order.length;
  order.forEach((slot, k) => (t.grid[slot] = n - 1 - k));
  t.raceIndex++;
  t.gained = null;
}
