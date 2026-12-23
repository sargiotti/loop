import { expect, it } from 'vitest';
import { getTrack } from '../tracks/index';
import { createSimState, stepSim } from './loop';

// Isla Volcán (I-01): la corriente del río lleva, y todos los Bots bajan la cascada y terminan la Carrera sin caer al vacío.
it('la corriente lleva y todos los Bots bajan la cascada y terminan', () => {
  const t = getTrack('isla-viaje');
  const flow = t.flows[0];
  const st = createSimState(t, 4, 1, Array(4).fill(true));
  let respawns = 0;
  let river = 0;
  for (let f = 0; f < 60 * 260 && st.race.phase !== 'finished'; f++) {
    const before = st.karts.map((k) => k.respawnTime);
    const at = st.karts.map((k) => [k.x, k.z]);
    stepSim(st, 1 / 60);
    st.karts.forEach((k, i) => {
      if (k.respawnTime > 0 && !before[i]) respawns++;
      const s = k.branch === 0 ? t.samples[k.trackHint].s : 0;
      if (s > flow.s0 + 30 && s < flow.s1 - 20) river = Math.max(river, Math.hypot(k.x - at[i][0], k.z - at[i][1]) * 60 - Math.hypot(k.vx, k.vz));
    });
  }
  expect(st.race.phase).toBe('finished');
  expect(respawns).toBe(0);
  expect(river).toBeGreaterThan(3);
}, 60000);
