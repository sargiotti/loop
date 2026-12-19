import { forwardSpeed } from '../sim/kart';
import type { KartState } from '../sim/kart';
import { kartConfig } from '../sim/kartConfig';
import type { KartFrame } from './scene';

// KartFrame interpolado entre el estado anterior y el actual (a = 0..1). Lo arma quien tenga los
// estados: la sim local o, en red, los snapshots de un Invitado.
export function buildKartFrame(kart: KartState, prev: KartState, a: number, wheelSpin: number): KartFrame {
  let dh = kart.heading - prev.heading;
  dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  const vf = forwardSpeed(kart);
  const lerp = (p: number, c: number): number => p + (c - p) * a;
  return {
    x: lerp(prev.x, kart.x),
    z: lerp(prev.z, kart.z),
    heading: prev.heading + dh * a,
    steer: lerp(prev.steerSmooth, kart.steerSmooth),
    wheelSpin,
    speedRatio: Math.min(1, Math.abs(vf) / kartConfig.maxSpeed),
    drifting: kart.drifting,
    driftLevel: kart.driftLevel,
    driftSlide: lerp(prev.driftSlide, kart.driftSlide),
    boosting: kart.boostTimeLeft > 0,
    nitro: kart.boostTimeLeft > 0 && kart.boostExtra > 0,
    vx: lerp(prev.vx, kart.vx),
    vz: lerp(prev.vz, kart.vz),
    speed: vf,
    yawRate: lerp(prev.yawRate, kart.yawRate),
    accelLong: kart.accelLong,
    impact: kart.impact,
    offTrack: kart.offTrack,
  };
}
