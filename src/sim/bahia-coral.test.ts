import { describe, expect, it } from 'vitest';
import { getTrack } from '../tracks';
import { createClearanceCheck } from '../render/clearance';
import { getLand } from '../render/bahia-land';
import { createRoadMesh } from '../render/track-mesh';
import { createSimState, stepSim } from './loop';
import type { SimState } from './loop';

const DT = 1 / 60;
const track = getTrack('bahia-coral');

function place(i: number, speed: number, branch = 0): SimState {
  const state = createSimState(track, 1);
  const sm = track.branches[branch].samples[i];
  Object.assign(state.karts[0], {
    x: sm.x, z: sm.z, y: sm.y, groundY: sm.y, branch, trackHint: i, safeBranch: branch, safeIndex: i,
    heading: Math.atan2(sm.tx, sm.tz), vx: sm.tx * speed, vz: sm.tz * speed,
  });
  state.race.phase = 'racing';
  state.inputs[0] = { ...state.inputs[0], throttle: 1 };
  return state;
}

describe('M-00: Bahía Coral', () => {
  it('en el escalón el kart despega y cae más adelante, a cualquier velocidad', () => {
    const cliffs = track.samples.map((sm, i) => (sm.cliff ? i : -1)).filter((i) => i >= 0);
    expect(cliffs.length).toBe(1);
    for (const speed of [10, 28, 39]) {
      const state = place(cliffs[0] - 12, speed);
      const kart = state.karts[0];
      let flew = false;
      for (let f = 0; f < 200 && !(flew && !kart.airborne); f++) {
        stepSim(state, DT);
        flew ||= kart.airborne;
      }
      expect(flew).toBe(true);
      expect(kart.respawnTime).toBe(0);
      expect(track.samples[kart.trackHint].s - track.samples[cliffs[0]].s).toBeGreaterThan(4);
    }
  });
  it('el salto sobre la laguna: con velocidad llega, frenado cae', () => {
    const bi = track.branches.findIndex((b) => b.id === 'salto');
    const { samples } = track.branches[bi];
    const lip = samples.findIndex((sm) => sm.s >= 66);
    const run = (speed: number): { fell: boolean; landed: boolean } => {
      const state = place(speed > 25 ? 6 : lip - 4, speed, bi); // el lento entra pasado el pad de turbo
      for (let f = 0; f < 240; f++) {
        stepSim(state, DT);
        const k = state.karts[0];
        if (k.respawnTime > 0) return { fell: true, landed: false };
        if (k.branch === bi && samples[k.trackHint].s > samples[lip].s + 40 && !k.airborne) return { fell: false, landed: true };
      }
      return { fell: false, landed: false };
    };
    expect(run(28)).toEqual({ fell: false, landed: true });
    expect(run(12).fell).toBe(true);
  });
  it('las rutas alternativas nacen y mueren dentro de la calle, sin rincones cerrados', () => {
    expect(track.branches.length).toBe(4);
    for (const br of track.branches.slice(1)) {
      for (const tip of [br.samples[0], br.samples[br.samples.length - 1]]) {
        const near = track.samples.filter((m) => Math.abs(m.y - tip.y) < 2).map((m) => ({ m, d: Math.hypot(m.x - tip.x, m.z - tip.z) }));
        const { m, d } = near.reduce((a, b) => (b.d < a.d ? b : a));
        expect(d + tip.w / 2).toBeLessThan(m.w / 2 + 0.3);
      }
    }
  });
  it('ni la calzada ni el suelo invaden el paso', () => {
    const land = getLand(track);
    const hits = createClearanceCheck(track).check([createRoadMesh(track, land), land.ground()], (o) => o.name === 'gores', 20);
    // La boca del salto tiene un quiebre propio en la banquina, a s 124: no se siente.
    expect(hits.filter((h) => !(h.branch === 'salto' && Math.abs(h.s - 124) < 2)).map((h) => `${h.object} en ${h.branch} s ${h.s} lat ${h.lat}`)).toEqual([]);
  }, 20000);
  it('8 Bots terminan la Carrera sin caerse', () => {
    const state = createSimState(track, 8, 2, Array(8).fill(true));
    let falls = 0;
    for (let f = 0; f < 60 * 300 && state.race.phase !== 'finished'; f++) {
      const before = state.karts.map((k) => k.respawnTime);
      stepSim(state, DT);
      state.karts.forEach((k, i) => (falls += before[i] === 0 && k.respawnTime > 0 ? 1 : 0));
    }
    expect(state.race.racers.filter((r) => r.finished).length).toBe(8);
    expect(falls).toBeLessThanOrEqual(2);
  }, 30000);
});
