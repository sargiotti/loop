import { expect, it } from 'vitest';
import kuro from '../tracks/kuro-city.json';
import { buildTrack } from '../sim/track';
import type { TrackData } from '../sim/track';
import { edgeStyles } from './road-edges';

it('un cordón pedido para toda la Pista se vuelve baranda en lo alto y en las curvas cerradas, y nunca queda sin borde', () => {
  const br = buildTrack(kuro as unknown as TrackData).branches[0];
  const [left] = edgeStyles(br, [{ s: [0, br.length + 1], style: 'curb' }]);
  expect(left).toHaveLength(br.samples.length);
  left.forEach((style, i) => {
    expect(['curb', 'rail']).toContain(style);
    if (br.samples[i].y > 6) expect(style).toBe('rail');
  });
  expect(left).toContain('curb');
  expect(edgeStyles(br, [])[0].every((x) => x === 'wall')).toBe(true);
});
