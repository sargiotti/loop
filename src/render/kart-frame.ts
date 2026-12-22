import { forwardSpeed } from '../sim/kart';
import type { KartState } from '../sim/kart';
import { kartConfig } from '../sim/kartConfig';
import { itemConfig } from '../sim/items';
import type { ItemKind } from '../sim/items';
import { surfaceTilt } from '../sim/track';
import type { Track } from '../sim/track';
import type { KartFrame } from './scene';

// KartFrame interpolado entre el estado anterior y el actual (a = 0..1). Lo arma quien tenga los
// estados: la sim local o, en red, los snapshots de un Invitado.
export function buildKartFrame(kart: KartState, prev: KartState, a: number, wheelSpin: number, track?: Track, item: ItemKind | null = null): KartFrame {
  let dh = kart.heading - prev.heading;
  dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  const vf = forwardSpeed(kart);
  const lerp = (p: number, c: number): number => p + (c - p) * a;
  // Trompo: 2 vueltas visuales con suavizado y un salto chico (no toca la sim).
  const spinFrac = kart.spinTime > 0 ? Math.min(1, kart.spinTime / itemConfig.spinTime) : 1;
  const sp = 1 - spinFrac;
  const spinAngle = kart.spinTime > 0 ? 4 * Math.PI * (sp * sp * (3 - 2 * sp)) : 0;
  const spinHop = kart.spinTime > 0 ? 0.4 * Math.sin(Math.PI * sp) : 0;
  // Inclinación del suelo (Pistas 3D): en el aire, el morro sigue la trayectoria.
  let pitch = 0;
  let roll = 0;
  if (track && track.branches.length > 0) {
    if (kart.airborne) {
      pitch = Math.atan2(kart.vy, Math.max(1, Math.hypot(kart.vx, kart.vz)));
    } else if (!track.flat) {
      const tilt = surfaceTilt(track, kart.x, kart.z, kart.heading, kart.trackHint, kart.branch);
      pitch = tilt.pitch;
      roll = tilt.roll;
    }
  }
  return {
    y: lerp(prev.y, kart.y),
    pitch,
    roll,
    airborne: kart.airborne,
    branch: kart.branch,
    hint: kart.trackHint,
    item,
    respawning: kart.respawnTime > 0,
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
    vy: kart.vy,
    speed: vf,
    yawRate: lerp(prev.yawRate, kart.yawRate),
    accelLong: kart.accelLong,
    impact: kart.impact,
    offTrack: kart.offTrack,
    spinAngle,
    spinHop,
    spinning: kart.spinTime > 0,
    trick: kart.trick === 0 ? 0 : Math.sign(kart.trick) * Math.max(0.001, 1 - Math.abs(lerp(prev.trick || kart.trick, kart.trick)) / kartConfig.trickTime),
  };
}
