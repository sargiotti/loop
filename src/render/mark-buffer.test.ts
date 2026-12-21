import { describe, expect, it } from 'vitest';
import { createMarkBuffer, createMarkTrail } from './mark-buffer';

describe('P-03b: marcas de Derrape', () => {
  it('no une dos Derrapes separados, ni a través de una reaparición', () => {
    const b = createMarkBuffer(64);
    const t = createMarkTrail();
    const run = (z0: number, z1: number): void => {
      for (let z = z0; z <= z1; z += 0.4) b.extend(t, -0.1, 0, z, 0.1, 0, z, z);
    };
    run(0, 6);
    b.cut(t); // termina el Derrape y empieza otro 2 m más adelante
    run(8, 12);
    run(40, 44); // salto de posición sin corte explícito
    let maxZ = 0;
    for (let i = 0; i < b.used; i++) {
      const z0 = b.pos[i * 12 + 2];
      const z1 = b.pos[i * 12 + 8];
      expect(z1 - z0).toBeLessThan(1.2);
      for (const [a, c] of [[6.1, 7.9], [12.1, 39.9]]) expect(z1 > a && z0 < c).toBe(false);
      maxZ = Math.max(maxZ, z1);
    }
    expect(b.used).toBeGreaterThan(10);
    expect(maxZ).toBeGreaterThan(43);
  });
});
