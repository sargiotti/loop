import { describe, expect, it } from 'vitest';
import testLoop from '../tracks/test-loop.json';
import { buildTrack } from './track';
import { createKart, forwardSpeed, stepKart } from './kart';
import { cloneKartConfig, defaultKartConfig } from './kartConfig';

describe('Derrape y Mini-turbo', () => {
  it('2.5 s de Derrape hacia adentro llega al nivel 3 y al soltar supera maxSpeed', () => {
    const track = buildTrack({ ...testLoop, width: 2000 }) // ancha: el Derrape no se cancela por salirse;
    const cfg = cloneKartConfig(defaultKartConfig);
    const k = createKart(track);
    const dt = 1 / 60;
    // Acelerar en recta hasta superar driftMinSpeed.
    for (let i = 0; i < 600 && k.vx * Math.sin(k.heading) + k.vz * Math.cos(k.heading) < 30; i++) {
      stepKart(k, { throttle: 1, brake: 0, steer: 0, drift: false, item: false }, track, cfg, dt);
    }
    // Derrapar 2.5 s hacia adentro; se corta el test si se cancela.
    let maxLevel = 0;
    for (let i = 0; i < 150; i++) {
      stepKart(k, { throttle: 1, brake: 0, steer: 1, drift: true, item: false }, track, cfg, dt);
      maxLevel = Math.max(maxLevel, k.driftLevel);
    }
    expect(k.drifting).toBe(true);
    expect(maxLevel).toBe(3);
    let maxV = 0;
    for (let i = 0; i < 60; i++) {
      stepKart(k, { throttle: 1, brake: 0, steer: 0, drift: false, item: false }, track, cfg, dt);
      maxV = Math.max(maxV, Math.hypot(k.vx, k.vz));
    }
    expect(k.drifting).toBe(false);
    expect(maxV).toBeGreaterThan(cfg.maxSpeed);
  });
});

describe('Giro con inercia', () => {
  it('yawRate crece gradual con steer constante y se estabiliza en el giro de antes', () => {
    const track = buildTrack({ ...testLoop, width: 2000 });
    const cfg = cloneKartConfig(defaultKartConfig);
    const k = createKart(track);
    const dt = 1 / 60;
    const gas = { throttle: 1 as const, brake: 0 as const, steer: 0, drift: false, item: false };
    for (let i = 0; i < 600 && forwardSpeed(k) < 20; i++) stepKart(k, gas, track, cfg, dt);
    const turn = { ...gas, throttle: 0 as const, steer: 1 };
    stepKart(k, turn, track, cfg, dt);
    const first = k.yawRate;
    for (let i = 0; i < 180; i++) stepKart(k, turn, track, cfg, dt);
    const vf = forwardSpeed(k);
    const steady = cfg.steerRate * (1 + (cfg.steerAtMax - 1) * Math.min(1, vf / cfg.maxSpeed)) * Math.min(1, vf / 4);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(steady * 0.3);
    expect(k.yawRate).toBeGreaterThan(steady * 0.9);
    expect(k.yawRate).toBeLessThan(steady * 1.1);
  });
});
