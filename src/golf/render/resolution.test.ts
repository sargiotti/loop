import { expect, test } from 'vitest';
import { createGovernor } from './resolution';

const feed = (g: ReturnType<typeof createGovernor>, ms: (step: number) => number, n = 2000): void => {
  for (let i = 0; i < n; i++) g.drew(ms(g.step));
};

test('si el teléfono llega, no baja la nitidez; un tirón suelto no cuenta', () => {
  const g = createGovernor(3);
  for (let i = 0; i < 600; i++) g.drew(i % 40 ? 16.7 : 90);
  expect(g.step).toBe(0);
});
test('si no llega, baja hasta que llega y se queda ahí', () => {
  const g = createGovernor(3);
  feed(g, (s) => [33, 16.7, 16.7][s]);
  expect(g.step).toBe(1);
});
test('con ahorro de batería el teléfono da 30 por segundo: no es falta de fuerza', () => {
  const g = createGovernor(3);
  for (let i = 0; i < 60; i++) g.idle(33.3);
  feed(g, () => 33.3);
  expect(g.step).toBe(0);
});
test('si bajar no ayuda, devuelve la nitidez', () => {
  const g = createGovernor(3);
  feed(g, () => 33.3);
  expect(g.step).toBe(0);
});
test('si el primer escalón no alcanza, prueba el otro', () => {
  const g = createGovernor(3);
  feed(g, (s) => [50, 33.3, 16.7][s]);
  expect(g.step).toBe(2);
});
