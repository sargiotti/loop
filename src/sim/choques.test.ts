// H1-05: choques que devuelven a la Carrera, anti-contramano y sin marcha atrás.
import { describe, expect, it } from 'vitest';
import { getTrack, trackIds } from '../tracks';
import { createKart, forwardSpeed, stepKart } from './kart';
import type { KartInput, KartState } from './kart';
import { kartConfig } from './kartConfig';
import { createSimState, stepSim, STEP_SECONDS } from './loop';
import { kartWallMargin, queryTrack } from './track';
import type { Track } from './track';
import { botConfig } from './bot';

const GAS: KartInput = { throttle: 1, brake: 0, steer: 0, drift: false, item: false };
const gray = getTrack('test-loop');
const nave = getTrack('nave-quemada');
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

// Kart en la muestra `i` de una rama, a `lat` m del centro y a `deg` grados (+ = izquierda) del sentido de la Pista.
function put(track: Track, i: number, lat: number, deg: number, speed: number, branch = 0): KartState {
  const sm = track.branches[branch].samples[i];
  const heading = Math.atan2(sm.tx, sm.tz) + (deg * Math.PI) / 180;
  const x = sm.x + sm.tz * lat;
  const z = sm.z - sm.tx * lat;
  const y = queryTrack(track, x, z, i, branch).y;
  return { ...createKart(track), x, z, y, groundY: y, branch, safeBranch: branch, trackHint: i, safeIndex: i, heading, vx: Math.sin(heading) * speed, vz: Math.cos(heading) * speed };
}
// Metros de Carrera que avanza en `seconds`.
function advance(track: Track, k: KartState, input: KartInput, seconds: number, each?: () => void): number {
  let s = queryTrack(track, k.x, k.z, k.trackHint, k.branch, k.y).s;
  let total = 0;
  for (let t = 0; t < seconds * 60; t++) {
    stepKart(k, input, track, kartConfig, STEP_SECONDS);
    const now = queryTrack(track, k.x, k.z, k.trackHint, k.branch, k.y).s;
    const d = now - s;
    total += d > track.length / 2 ? d - track.length : d < -track.length / 2 ? d + track.length : d;
    s = now;
    each?.();
  }
  return total;
}
// Ángulo (grados) entre el rumbo y el sentido de la Pista, con signo.
function angle(track: Track, k: KartState): number {
  const sm = track.branches[k.branch].samples[k.trackHint];
  return (wrap(k.heading - Math.atan2(sm.tx, sm.tz)) * 180) / Math.PI;
}

describe('El muro devuelve a la Carrera', () => {
  // 28 m/s en la recta de la Pista gris, desde el borde del asfalto; segundos perdidos contra ir derecho, en 4 s.
  // El objetivo de 20° era ~0,4 s: solo el tope fuera de la Pista ya cuesta 0,7 s (ver el informe de la spec).
  it.each([[20, 0.8], [50, 0.95], [88, 1.25], [120, 1.75]])('a %i° pierde como mucho %f s y sale hacia adelante', (deg, max) => {
    const ref = advance(gray, put(gray, 20, 0, 0, 28), GAS, 4);
    for (const side of [1, -1]) {
      const k = put(gray, 20, side * 7, side * deg, 28);
      expect((ref - advance(gray, k, GAS, 4)) / 28).toBeLessThan(max);
      expect(Math.abs(angle(gray, k))).toBeLessThan(10);
      expect(forwardSpeed(k)).toBeGreaterThan(15);
    }
  });

  it('el rumbo gira sin saltos y no vibra contra el muro', () => {
    for (const steer of [0, 1]) {
      const k = put(gray, 20, 9, 88, 28);
      let prev = k.heading;
      let maxStep = 0;
      let flips = 0;
      let lastYaw = 0;
      advance(gray, k, { ...GAS, steer }, 2, () => {
        maxStep = Math.max(maxStep, Math.abs(k.heading - prev));
        prev = k.heading;
        if (Math.abs(k.yawRate) > 0.3 && k.yawRate * lastYaw < 0) flips++;
        if (Math.abs(k.yawRate) > 0.3) lastYaw = k.yawRate;
      });
      expect(maxStep).toBeLessThan(0.2);
      expect(flips).toBeLessThanOrEqual(2); // con el volante contra el muro: sale, vuelve a apoyarse y se asienta
      expect(Math.abs(k.yawRate)).toBeLessThan(0.2);
    }
  });

  it('chocar de frente una isla o un poste lo rodea y sigue', () => {
    for (const gore of nave.gores) {
      const p = gore.pts[0];
      const br = nave.branches[gore.branch];
      let i = 0;
      br.samples.forEach((sm, j) => { if (Math.hypot(sm.x - p.x, sm.z - p.z) < Math.hypot(br.samples[i].x - p.x, br.samples[i].z - p.z)) i = j; });
      const from = Math.max(0, i - 15);
      const sm = br.samples[from];
      for (const off of [-0.6, 0, 0.6]) {
        const lat = (p.x - sm.x) * sm.tz - (p.z - sm.z) * sm.tx + off;
        const k = put(nave, from, lat, 0, 20, gore.branch);
        expect(advance(nave, k, GAS, 2.5)).toBeGreaterThan(15);
        expect(k.stuckTime).toBe(0);
      }
    }
  });

  it('una curva raspando el muro exterior es más lenta que por la línea', () => {
    for (const [track, i, sign] of [[gray, 480, 1], [gray, 900, 1], [nave, 345, -1], [nave, 870, -1]] as const) {
      const time = (k: KartState, input: () => KartInput): number => {
        let total = 0;
        for (let t = 0; t < 600; t++) {
          total += advance(track, k, input(), STEP_SECONDS);
          if (total > 70) return t / 60;
        }
        return 99;
      };
      const line = put(track, i, 0, 0, 24);
      const clean = time(line, () => {
        const q = queryTrack(track, line.x, line.z, line.trackHint, line.branch, line.y);
        const next = track.samples[(q.index + 12) % track.samples.length];
        const d = wrap(Math.atan2(next.x - line.x, next.z - line.z) - line.heading);
        return { ...GAS, throttle: Math.hypot(line.vx, line.vz) < 22 ? 1 : 0, steer: Math.max(-1, Math.min(1, d * 3)) };
      });
      const edge = -sign * (track.samples[i].w / 2 + kartWallMargin(track));
      for (const steer of [0, -sign, sign * 0.3]) {
        const scrape = put(track, i, edge, 0, 24);
        expect(time(scrape, () => ({ ...GAS, steer }))).toBeGreaterThan(clean + 0.1);
      }
    }
  });

  it('apoyado en el muro no se sostiene un Derrape ni se carga el Mini-turbo', () => {
    const k = put(gray, 20, 10, 10, 26);
    let maxLevel = 0;
    let boost = 0;
    advance(gray, k, { ...GAS, steer: 1, drift: true }, 3, () => {
      maxLevel = Math.max(maxLevel, k.driftLevel);
      boost = Math.max(boost, k.boostTimeLeft);
    });
    expect(k.drifting).toBe(false);
    expect(maxLevel).toBe(0);
    expect(boost).toBe(0);
  });
});

describe('Siempre hacia adelante', () => {
  it('desde cualquier rumbo, parado o en marcha, a los 2 s de acelerar va hacia adelante', () => {
    for (const [track, i] of [[gray, 60], [gray, 480], [nave, 1850], [nave, 870]] as const) {
      for (let deg = -180; deg < 180; deg += 15) {
        if (Math.abs(deg) === 90) continue; // justo de costado cruza la Pista: es manejo normal
        for (const speed of [0, 12, 28]) {
          const k = put(track, i, 0, deg, speed);
          advance(track, k, GAS, 2);
          const sm = track.samples[k.trackHint];
          expect(Math.abs(angle(track, k)), `${i} ${deg} ${speed}`).toBeLessThan(91);
          expect(k.vx * sm.tx + k.vz * sm.tz, `${i} ${deg} ${speed}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('en contramano gira en menos de 1 s, por el lado que pide el volante', () => {
    for (const steer of [1, -1]) {
      const k = put(gray, 60, 0, 180, 0);
      let turned = 0;
      let prev = k.heading;
      let time = 0;
      advance(gray, k, { ...GAS, steer }, 1.2, () => {
        turned += k.heading - prev;
        prev = k.heading;
        if (Math.abs(angle(gray, k)) > 30) time += STEP_SECONDS;
      });
      expect(Math.sign(turned)).toBe(steer);
      expect(time).toBeLessThan(1);
    }
  });

  it('el giro automático no actúa en el aire, en Trompo ni sin acelerar', () => {
    const cases: [Partial<KartState>, KartInput][] = [
      [{ airborne: true, y: 30 }, GAS],
      [{ spinTime: 5 }, GAS],
      [{}, { ...GAS, throttle: 0 }],
    ];
    for (const [state, input] of cases) {
      const k = Object.assign(put(gray, 60, 0, 170, 10), state);
      advance(gray, k, input, 0.8);
      expect(k.autoTurn).toBe(0);
      expect(Math.abs(angle(gray, k))).toBeGreaterThan(150);
    }
  });

  it('frenando nunca retrocede: para y se queda quieto, también en subidas y bajadas', () => {
    const spots: [Track, number][] = [[gray, 60], ...[440, 600, 700, 1100].map((i): [Track, number] => [nave, i])];
    for (const [track, i] of spots) {
      for (const input of [{ ...GAS, throttle: 0 as const, brake: 1 as const }, { ...GAS, brake: 1 as const }]) {
        const k = put(track, i, 0, 0, 20);
        let min = Infinity;
        advance(track, k, input, 3, () => (min = Math.min(min, forwardSpeed(k))));
        expect(min).toBeGreaterThan(-0.01);
        expect(Math.hypot(k.vx, k.vz)).toBeLessThan(0.05);
      }
    }
  });
});

describe('Bots sin marcha atrás', () => {
  const LIMIT: Record<string, number> = { 'test-loop': 116, 'nave-quemada': 214, 'kuro-city': 240, 'bahia-coral': 222, 'isla-muestra': 120 }; // s de media
  it.each(trackIds)('%s: 3 semillas completan la Carrera sin quedar trabados', (id) => {
    botConfig.difficulty = 'normal';
    for (const seed of [1, 2, 3]) {
      const st = createSimState(getTrack(id), 8, seed, Array(8).fill(true));
      let stuck = 0;
      for (let t = 0; t < 60 * 300 && st.race.phase !== 'finished'; t++) {
        stepSim(st, STEP_SECONDS);
        for (const k of st.karts) stuck = Math.max(stuck, k.stuckTime);
      }
      const times = st.race.racers.filter((r) => r.finished).map((r) => r.finishTime);
      expect(times).toHaveLength(8);
      expect(stuck).toBeLessThan(kartConfig.stuckTime);
      // Media medida antes de H1-05: 112,8-113,8 s en la Pista gris y 206,4-211,7 s en Nave Quemada; Kuro City (K-01), ~232 s.
      expect(times.reduce((a, b) => a + b, 0) / 8).toBeLessThan(LIMIT[id]);
    }
  }, 120000);
});
