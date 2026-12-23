// Errores encontrados en la auditoría de las Pistas (Q-01), para que no vuelvan.
import { describe, expect, it } from 'vitest';
import { getTrack, tournamentTrackIds } from '../tracks';
import { createSimState, stepSim } from './loop';
import type { SimState } from './loop';
import { queryTrack, sampleAhead } from './track';

const DT = 1 / 60;
function at(id: string, s: number, lat: number, speed: number, turn = 0, count = 1): SimState {
  const st = createSimState(getTrack(id), count);
  const i = st.track.samples.findIndex((m) => m.s >= s);
  const sm = st.track.samples[i];
  const heading = Math.atan2(sm.tx, sm.tz) + turn;
  const [x, z] = [sm.x + sm.tz * lat, sm.z - sm.tx * lat];
  const { y } = queryTrack(st.track, x, z, i, 0);
  Object.assign(st.karts[0], { x, z, y, groundY: y, trackHint: i, safeIndex: i, heading, vx: Math.sin(heading) * speed, vz: Math.cos(heading) * speed });
  st.race.phase = 'racing';
  st.race.countdownLeft = 0;
  return st;
}
const go = (st: SimState, steer = 0, item = false): void => {
  st.inputs[0] = { throttle: 1, brake: 0, steer, drift: false, item };
  stepSim(st, DT);
};

describe('arreglos de la auditoría', () => {
  it('entrar a una rampa por el costado no catapulta', () => {
    for (const id of ['nave-quemada', 'kuro-city', 'bahia-coral']) {
      for (const r of getTrack(id).ramps) {
        const side = -Math.sign(r.lateral);
        for (let ds = 0; ds < 4; ds += 0.2) {
          for (const v of [6, 12, 20]) {
            const st = at(id, r.s0 + ds, r.lateral + side * (r.w / 2 + 1.5), v, -side * 0.8);
            for (let n = 0; n < 60; n++) {
              go(st);
              const k = st.karts[0];
              expect(k.y - queryTrack(st.track, k.x, k.z, k.trackHint, k.branch, k.y).y).toBeLessThan(2.2);
            }
          }
        }
      }
    }
  });
  it('en los empalmes, pegado a los muros, no hay tirones', () => {
    for (const id of ['nave-quemada', 'kuro-city', 'bahia-coral']) {
      const { branches } = getTrack(id);
      for (let b = 1; b < branches.length; b++) {
        for (const lane of [-9, -6, 6, 9]) {
          for (const take of [0, b]) {
            const st = at(id, branches[b].from - 40, Math.sign(lane) * 5, 27);
            for (let n = 0; n < 60 * 11; n++) {
              const k = st.karts[0];
              const a = sampleAhead(st.track, k.branch, k.trackHint, 14, take, false);
              const w = Math.sign(lane) * Math.min(Math.abs(lane), a.w / 2 + 1.2);
              const e = Math.atan2(a.x + a.tz * w - k.x, a.z - a.tx * w - k.z) - k.heading;
              const [x, z, v, still] = [k.x, k.z, Math.hypot(k.vx, k.vz), k.respawnTime > 0];
              go(st, Math.max(-1, Math.min(1, Math.atan2(Math.sin(e), Math.cos(e)) * 2.5)));
              if (!still && k.respawnTime <= 0) expect(Math.hypot(k.x - x, k.z - z) - v * DT).toBeLessThan(1);
            }
          }
        }
      }
    }
  });
  it('en los desniveles de Kuro City se salta aunque se roce el muro', () => {
    for (const s of [1194, 1366]) {
      for (const lat of [-9, 9]) {
        const st = at('kuro-city', s - 12, lat, 27, Math.sign(lat) * 0.1);
        for (let n = 0; n < 50; n++) {
          const { y, airborne } = st.karts[0];
          go(st);
          if (!airborne && !st.karts[0].airborne) expect(y - st.karts[0].y).toBeLessThan(1);
        }
      }
    }
  });
  it('el Aceite tirado en un salto cae al suelo', () => {
    const r = getTrack('nave-quemada').ramps[0];
    const st = at('nave-quemada', r.s0 - 6, r.lateral, 28);
    st.kartItems[0].item = 'oil';
    for (let n = 0; n < 120 && !st.objects.length; n++) go(st, 0, st.karts[0].airTime > 0.2 && st.karts[0].airborne);
    const [o] = st.objects;
    expect(o.y).toBeCloseTo(queryTrack(st.track, o.x, o.z, o.index, o.branch).y, 3);
  });
  it('reapareciendo no se recibe un Trompo', () => {
    const st = at('nave-quemada', 100, 0, 0);
    st.karts[0].respawnTime = 1;
    const k = st.karts[0];
    st.objects.push({ kind: 'oil', x: k.x, z: k.z, heading: 0, owner: 0, life: 9, speed: 0, bounces: 0, id: 1, y: k.y, branch: 0, index: k.trackHint });
    go(st);
    expect(k.spinTime).toBe(0);
  });
  it('un golpe del camión cuesta poco más que un Trompo, no una frenada en seco', () => {
    const [h] = getTrack('kuro-city').hazards;
    let hits = 0;
    for (let t0 = 0; t0 < 7; t0 += 0.25) {
      const st = at('kuro-city', h.s - 20, 0, 28);
      st.raceTime = t0;
      const k = st.karts[0];
      for (let n = 0; n < 150 && k.spinTime === 0; n++) go(st);
      if (k.spinTime === 0) continue;
      hits++;
      // Mientras el camión le tapa el paso queda parado; 1,5 s después ya tiene que venir andando.
      for (let n = 0; n < 90; n++) go(st);
      expect(k.vx * h.tx + k.vz * h.tz).toBeGreaterThan(10);
    }
    expect(hits).toBeGreaterThan(2);
  });
  it('el Torneo no usa la Pista de prueba y pasa por todas las temáticas', () => {
    expect(tournamentTrackIds).not.toContain('test-loop');
    expect(new Set(tournamentTrackIds)).toEqual(new Set(['nave-quemada', 'kuro-city', 'bahia-coral']));
  });
});
