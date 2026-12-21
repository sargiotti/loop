import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cameraConfig, createChaseCamera } from './camera';
import type { ChaseInput } from './camera';

const DT = 1 / 60;
const still: ChaseInput = {
  x: 0, z: 0, heading: 0, vx: 0, vz: 0, speedRatio: 0, boosting: false, accelLong: 0, drifting: false, yawRate: 0, impact: 0, offTrack: false,
};
// Kart quieto en el origen: la cámara queda en -Z, a `back` m.
function settle(f: Partial<ChaseInput>, seconds = 3) {
  const cam = new THREE.PerspectiveCamera();
  const chase = createChaseCamera(cam);
  const run = (g: Partial<ChaseInput>, s: number): void => {
    for (let i = 0; i < Math.round(s / DT); i++) chase.update({ ...still, ...g }, DT);
  };
  run(f, seconds);
  return { cam, run };
}

describe('cámara: sensación de velocidad', () => {
  it('abre poco a media velocidad y todo en crucero', () => {
    const { fovMin, fovMax, fovCruise } = cameraConfig;
    const part = (ratio: number): number => (settle({ speedRatio: ratio }).cam.fov - fovMin) / (fovMax - fovMin);
    expect(part(fovCruise / 2)).toBeLessThan(0.25);
    expect(part(fovCruise)).toBeCloseTo(1, 2);
  });

  it('el turbo entra rápido y se va lento', () => {
    const { cam, run } = settle({});
    run({ boosting: true }, 0.2);
    expect(cam.fov - cameraConfig.fovMin).toBeGreaterThan(cameraConfig.fovBoost * 0.85);
    run({ boosting: true }, 1);
    run({}, 0.2);
    expect(cam.fov - cameraConfig.fovMin).toBeGreaterThan(cameraConfig.fovBoost * 0.5);
  });

  it('se atrasa al acelerar y se acerca al frenar, sin pasar de pullBack', () => {
    const { back, pullBack } = cameraConfig;
    expect(-settle({ accelLong: 100 }).cam.position.z).toBeCloseTo(back + pullBack, 2);
    expect(-settle({ accelLong: -100 }).cam.position.z).toBeCloseTo(back - pullBack, 2);
  });
});
