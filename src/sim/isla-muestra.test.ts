import { expect, it } from 'vitest';
import { getTrack } from '../tracks/index';
import { createSimState, stepSim } from './loop';
import { queryTrack } from './track';

// Muestra de la isla (I-00): la corriente empuja, el cauce es una U y la cascada se salta sin caer al vacío.
it('la corriente lleva y todos los Bots bajan la cascada y terminan', () => {
  const t = getTrack('isla-muestra');
  const m = t.samples[Math.round((150 / t.length) * t.samples.length)];
  const y = (lat: number): number => queryTrack(t, m.x + m.tz * lat, m.z - m.tx * lat, t.samples.indexOf(m)).y;
  expect(y(8) - y(0)).toBeGreaterThan(1.5);
  const st = createSimState(t, 4, 3, Array(4).fill(true));
  let respawns = 0;
  let river = 0;
  for (let f = 0; f < 60 * 150 && st.race.phase !== 'finished'; f++) {
    const before = st.karts.map((k) => k.respawnTime);
    const [x, z] = [st.karts[0].x, st.karts[0].z];
    stepSim(st, 1 / 60);
    const k = st.karts[0];
    if (t.samples[k.trackHint].s > 120 && t.samples[k.trackHint].s < 240) river = Math.max(river, Math.hypot(k.x - x, k.z - z) * 60 - Math.hypot(k.vx, k.vz));
    st.karts.forEach((q, i) => { if (q.respawnTime > 0 && !before[i]) respawns++; });
  }
  expect(st.race.phase).toBe('finished');
  expect(respawns).toBe(0);
  expect(river).toBeGreaterThan(3);
});
