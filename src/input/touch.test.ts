import { describe, expect, it } from 'vitest';
import type { KartInput } from '../sim/kart';
import { combineInputs } from './index';
import { buttonsAt, padInput, padLayout, padScale, pressedButtons, stickValue, stickyOf } from './touch';

const idle: KartInput = { throttle: 0, brake: 0, steer: 0, drift: false, item: false };

describe('combineInputs', () => {
  it('gana el valor no nulo y suma el steer limitado', () => {
    const r = combineInputs({ ...idle, throttle: 1, steer: 1 }, { ...idle, drift: true, steer: 0.5 });
    expect(r).toEqual({ throttle: 1, brake: 0, steer: 1, drift: true, item: false });
    expect(combineInputs({ ...idle, steer: 1 }, { ...idle, steer: -1 }).steer).toBe(0);
  });
});

describe('stickValue', () => {
  it('zona muerta del 10 % y saturación en el radio', () => {
    expect(stickValue(5, 60)).toBe(0);
    expect(stickValue(-5, 60)).toBe(0);
    expect(stickValue(60, 60)).toBe(1);
    expect(stickValue(-200, 60)).toBe(-1);
    expect(stickValue(33, 60)).toBeGreaterThan(0);
    expect(stickValue(33, 60)).toBeLessThan(1);
  });
});

describe('botones', () => {
  const layout = padLayout(915, 412);
  const s = padScale(412);
  it('un dedo que parte de Acelerar y se desliza a Derrape mantiene los dos', () => {
    const start = buttonsAt(layout, layout.accel.cx, layout.accel.cy, s);
    expect(start.has('accel')).toBe(true);
    const finger = { sticky: stickyOf(start), hits: buttonsAt(layout, layout.drift.cx, layout.drift.cy, s) };
    const p = pressedButtons([finger]);
    expect(p.has('accel') && p.has('drift')).toBe(true);
  });
  it('Ítem y Frenar no son pegajosos', () => {
    const hits = buttonsAt(layout, layout.item.cx, layout.item.cy, s);
    expect(stickyOf(hits).size).toBe(0);
  });
});

describe('padInput', () => {
  it('sin controles táctiles activos no aporta nada; en celular acelera solo y el freno corta', () => {
    expect(padInput(false, true, new Set(), 0)).toEqual(idle);
    expect(padInput(true, true, new Set(), 0).throttle).toBe(1);
    expect(padInput(true, true, new Set(['brake']), 0)).toMatchObject({ throttle: 0, brake: 1 });
    expect(padInput(true, false, new Set(), 0).throttle).toBe(0);
  });
});
