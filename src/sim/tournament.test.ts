import { describe, expect, it } from 'vitest';
import { createTournament, finishRace, nextRace, standingOrder } from './tournament';

const T = (n: number) => createTournament(Array(n).fill({}), ['a', 'b', 'c', 'd']);

describe('Torneo', () => {
  it('4 Carreras con órdenes fijos: totales y ganador', () => {
    const t = T(3);
    const orders = [[0, 1, 2], [1, 0, 2], [2, 0, 1], [0, 2, 1]];
    orders.forEach((o, i) => {
      finishRace(t, o);
      expect(t.done).toBe(i === 3);
      if (!t.done) nextRace(t);
    });
    // slot0: 15+12+12+15=54; slot1: 12+15+10+10=47; slot2: 10+10+15+12=47
    expect(t.points).toEqual([54, 47, 47]);
    expect(standingOrder(t.points, t.lastOrder)).toEqual([0, 2, 1]); // 1 y 2 empatan: 2 fue 2.º en la última
  });

  it('empate: gana la mejor posición de la última Carrera', () => {
    expect(standingOrder([10, 10], [1, 0])).toEqual([1, 0]);
  });

  it('la parrilla de la Carrera 2 es inversa a la tabla', () => {
    const t = T(3);
    expect(t.grid).toEqual([0, 1, 2]);
    finishRace(t, [1, 2, 0]); // tabla: 1, 2, 0
    nextRace(t);
    expect(t.grid[1]).toBe(2); // el primero larga último
    expect(t.grid[2]).toBe(1);
    expect(t.grid[0]).toBe(0);
    expect(t.raceIndex).toBe(1);
  });
});

import { decodeStart, decodeTournament } from '../net/protocol';

describe('mensaje tournament', () => {
  const ok = { race: 2, total: 4, points: [15, 12], gained: [15, 12], lastOrder: [1, 0], done: false };
  it('ida y vuelta por JSON', () => {
    expect(decodeTournament(JSON.parse(JSON.stringify(ok)), 2)).toEqual(ok);
  });
  it('rechaza basura', () => {
    expect(decodeTournament(null)).toBeNull();
    expect(decodeTournament('x')).toBeNull();
    expect(decodeTournament({ ...ok, race: 5 })).toBeNull();
    expect(decodeTournament({ ...ok, points: [1, 'a'] })).toBeNull();
    expect(decodeTournament({ ...ok, gained: [99, 0] })).toBeNull();
    expect(decodeTournament({ ...ok, gained: [1] })).toBeNull();
    expect(decodeTournament({ ...ok, done: 1 })).toBeNull();
    expect(decodeTournament(ok, 3)).toBeNull();
    expect(decodeTournament({ ...ok, lastOrder: [0, 0] })).toBeNull();
    expect(decodeTournament({ ...ok, lastOrder: [0, 2] })).toBeNull();
    expect(decodeTournament({ ...ok, lastOrder: [0] })).toBeNull();
  });
  it('start: modo y tabla validados', () => {
    const slots = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
    expect(decodeStart({ slots, seed: 1 })!.mode).toBe('single');
    expect(decodeStart({ slots, seed: 1, mode: 'tournament', race: 2, total: 4, points: [15, 12] })!.race).toBe(2);
    expect(decodeStart({ slots, seed: 1, mode: 'tournament', race: 2, total: 4, points: [15] })).toBeNull();
    expect(decodeStart({ slots, seed: 1, mode: 'tournament', race: 9, total: 4, points: [1, 2] })).toBeNull();
  });
});
