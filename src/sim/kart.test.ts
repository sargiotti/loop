import { describe, expect, it } from 'vitest';
import testLoop from '../tracks/test-loop.json';
import { buildTrack } from './track';
import { createKart, stepKart } from './kart';
import { cloneKartConfig, defaultKartConfig } from './kartConfig';

describe('Derrape y Mini-turbo', () => {
  it('2.5 s de Derrape hacia adentro llega al nivel 3 y al soltar supera maxSpeed', () => {
    const track = buildTrack({ ...testLoop, width: 2000 }) // ancha: el Derrape no se cancela por salirse;
    const cfg = cloneKartConfig(defaultKartConfig);
    const k = createKart(track);
    const dt = 1 / 60;
    // Acelerar en recta hasta superar driftMinSpeed.
    for (let i = 0; i < 600 && k.vx * Math.sin(k.heading) + k.vz * Math.cos(k.heading) < 30; i++) {
      stepKart(k, { throttle: 1, brake: 0, steer: 0, drift: false }, track, cfg, dt);
    }
    // Derrapar 2.5 s hacia adentro; se corta el test si se cancela.
    let maxLevel = 0;
    for (let i = 0; i < 150; i++) {
      stepKart(k, { throttle: 1, brake: 0, steer: 1, drift: true }, track, cfg, dt);
      maxLevel = Math.max(maxLevel, k.driftLevel);
    }
    expect(k.drifting).toBe(true);
    expect(maxLevel).toBe(3);
    let maxV = 0;
    for (let i = 0; i < 60; i++) {
      stepKart(k, { throttle: 1, brake: 0, steer: 0, drift: false }, track, cfg, dt);
      maxV = Math.max(maxV, Math.hypot(k.vx, k.vz));
    }
    expect(k.drifting).toBe(false);
    expect(maxV).toBeGreaterThan(cfg.maxSpeed);
  });
});
