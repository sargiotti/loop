import { describe, expect, it } from 'vitest';
import { getTrack } from '../tracks';
import { createHazardPose, hazardAt } from './hazards';
import { createSimState, stepSim } from './loop';
import type { SimState } from './loop';

const DT = 1 / 60;
function at(id: string, s: number, lateral: number, speed: number, raceTime = 0): SimState {
  const st = createSimState(getTrack(id), 1);
  const i = Math.round(s);
  const sm = st.track.samples[i];
  Object.assign(st.karts[0], {
    x: sm.x + sm.tz * lateral, z: sm.z - sm.tx * lateral, y: sm.y - lateral * Math.tan(sm.bank), trackHint: i, safeIndex: i,
    heading: Math.atan2(sm.tx, sm.tz), vx: sm.tx * speed, vz: sm.tz * speed,
  });
  st.race.phase = 'racing';
  st.race.countdownLeft = 0;
  st.raceTime = raceTime;
  return st;
}
// Corre hasta caer del salto. `press`: s respecto del despegue en que aprieta Derrape.
function jump(id: string, ramp: number, press: number | null): { air: number; boost: number; dist: number } {
  const t = getTrack(id).ramps[ramp];
  const run = (pressAt: number): { off: number; land: number; boost: number; dist: number } => {
    const st = at(id, t.s0 - 6, t.lateral, 28);
    let off = -1;
    let x = 0;
    for (let n = 0; n < 240; n++) {
      st.inputs[0] = { throttle: 1, brake: 0, steer: 0, drift: n >= pressAt && n < pressAt + 6, item: false };
      st.karts[0].boostTimeLeft = Math.min(st.karts[0].boostTimeLeft, 2);
      stepSim(st, DT);
      const k = st.karts[0];
      if (off < 0 && k.airborne) {
        off = n;
        x = k.x;
      }
      if (off >= 0 && !k.airborne) return { off, land: n, boost: k.boostTimeLeft, dist: Math.abs(k.x - x) };
    }
    throw new Error('no cayó');
  };
  const base = run(1e9);
  const r = press === null ? base : run(base.off + Math.round(press / DT));
  return { air: (r.land - r.off) * DT, boost: r.boost, dist: r.dist };
}

describe('rampas con truco', () => {
  for (const id of ['nave-quemada', 'kuro-city', 'bahia-coral']) {
    for (const r of [0, 1]) {
      it(`${id} ${r}: el turbo solo sale con Derrape a tiempo`, () => {
        const plain = jump(id, r, null);
        expect(plain.air).toBeGreaterThan(0.45);
        expect(plain.air).toBeLessThan(1);
        expect(plain.boost).toBe(0);
        expect(jump(id, r, 0).boost).toBeGreaterThan(0.5);
        expect(jump(id, r, -0.1).boost).toBeGreaterThan(0.5);
        expect(jump(id, r, -0.32).boost).toBe(0);
        expect(jump(id, r, 0.4).boost).toBe(0);
      });
    }
  }
  it('el costado de la rampa se choca, y por al lado no se salta', () => {
    const r = getTrack('nave-quemada').ramps[0];
    const st = at('nave-quemada', r.s0 + 6, r.lateral - r.w / 2 - 1.2, 20);
    st.karts[0].heading += 0.5;
    let top = 0;
    for (let n = 0; n < 40; n++) {
      st.inputs[0] = { throttle: 1, brake: 0, steer: 0.4, drift: false, item: false };
      stepSim(st, DT);
      if (st.karts[0].airborne) throw new Error('saltó');
      top = Math.max(top, st.karts[0].y);
    }
    expect(top).toBeLessThan(0.4);
  });
});

describe('Peligros', () => {
  it('la campana y el camión hacen Trompo, y a destiempo no', () => {
    for (const id of ['nave-quemada', 'kuro-city', 'bahia-coral']) {
      const h = getTrack(id).hazards[0];
      const p = createHazardPose();
      let hits = 0;
      let safe = 0;
      for (let t0 = 0; t0 < 7; t0 += 0.35) {
        const st = at(id, h.s - 14, 0, 28, t0);
        let spun = false;
        for (let n = 0; n < 60; n++) {
          st.inputs[0] = { throttle: 1, brake: 0, steer: 0, drift: false, item: false };
          stepSim(st, DT);
          spun ||= st.karts[0].spinTime > 0;
        }
        expect(Math.abs(hazardAt(h, st.raceTime, p).lat)).toBeLessThan(16);
        if (spun) hits++;
        else safe++;
      }
      expect(hits).toBeGreaterThan(1);
      expect(safe).toBeGreaterThan(4);
    }
  });
  it('los Bots esquivan casi siempre, y algunos hacen el truco', () => {
    for (const id of ['nave-quemada', 'kuro-city', 'bahia-coral']) {
      let passes = 0;
      let spins = 0;
      let jumps = 0;
      let tricks = 0;
      for (let t0 = 0; t0 < 14; t0 += 1.3) {
        const st = createSimState(getTrack(id), 6, 1 + Math.round(t0 * 10), Array(6).fill(true));
        const from = st.track.ramps[0].s0 - 75;
        st.karts.forEach((k, i) => Object.assign(k, at(id, from - i * 9, i % 2 ? 2 : -2, 26).karts[0]));
        st.race.phase = 'racing';
        st.race.countdownLeft = 0;
        st.raceTime = t0;
        const was = st.karts.map(() => ({ spin: false, air: false, trick: false }));
        for (let n = 0; n < 60 * 9; n++) {
          stepSim(st, DT);
          st.karts.forEach((k, i) => {
            const h = st.track.hazards[0];
            if (k.spinTime > 0 && !was[i].spin && Math.hypot(k.x - h.x, k.z - h.z) < 14) spins++;
            if (k.rampJump && !was[i].air) jumps++;
            if (k.trick !== 0 && !was[i].trick) tricks++;
            was[i] = { spin: k.spinTime > 0, air: k.rampJump, trick: k.trick !== 0 };
          });
        }
        passes += 6;
      }
      console.info(id, { passes, spins, jumps, tricks });
      expect(spins / passes).toBeLessThan(0.2);
      expect(jumps).toBeGreaterThan(passes * 0.25);
      expect(tricks).toBeGreaterThan(5);
    }
  });
});
