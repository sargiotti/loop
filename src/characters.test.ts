import { describe, expect, it } from 'vitest';
import { assignCharacters, CHARACTERS } from './characters';

describe('C-03: reparto de Personajes', () => {
  it('respeta lo elegido, aunque se repita, y los Bots usan los libres', () => {
    const all = assignCharacters(['dealer', 'dealer', undefined, undefined, 'nadie']);
    expect(all.slice(0, 2)).toEqual(['dealer', 'dealer']);
    expect(new Set(all).size).toBe(4);
  });
  it('8 karts sin repetir', () => {
    expect(new Set(assignCharacters(['sergio', ...Array(7).fill(undefined)])).size).toBe(CHARACTERS.length);
  });
});
