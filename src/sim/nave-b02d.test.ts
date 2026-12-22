import { afterEach, describe, expect, it } from 'vitest';
import { getTrack } from '../tracks';
import { branchSampleAt, KART_HALF_W, KART_WALL_MARGIN, queryTrack, SHOULDER_W, sampleAhead } from './track';
import { createKart, stepKart } from './kart';
import { kartConfig } from './kartConfig';
import { botConfig } from './bot';
import { createSimState, stepSim, STEP_SECONDS } from './loop';

const track = getTrack('nave-quemada');
const NO = { throttle: 1 as const, brake: 0 as const, steer: 0, drift: false, item: false };

// Kart a 25 m/s en la recta de ataque, a 3 m de la pared derecha, con rumbo `ang` grados hacia ella.
function hitWall(ang: number): { k: ReturnType<typeof createKart>; firstSpeed: number; contactLateral: number } {
  const k = createKart(track);
  const i = branchSampleAt(track.branches[0], 1850);
  const sm = track.samples[i];
  const lat = -(sm.w / 2 + KART_WALL_MARGIN - 3);
  const h0 = Math.atan2(sm.tx, sm.tz) - (ang * Math.PI) / 180;
  Object.assign(k, { x: sm.x + sm.tz * lat, z: sm.z - sm.tx * lat, y: sm.y, groundY: sm.y, trackHint: i, safeIndex: i, heading: h0, vx: Math.sin(h0) * 25, vz: Math.cos(h0) * 25 });
  let firstSpeed = 0;
  let contactLateral = 0;
  for (let t = 0; t < 120; t++) {
    const before = k.impact;
    stepKart(k, NO, track, kartConfig, STEP_SECONDS);
    if (!firstSpeed && k.impact > before && k.impact > 0.05) {
      firstSpeed = Math.hypot(k.vx, k.vz);
      contactLateral = queryTrack(track, k.x, k.z, k.trackHint, 0, k.y).lateral;
    }
  }
  return { k, firstSpeed, contactLateral };
}

describe('B-02d: colisión y banquina', () => {
  it('un roce de 10° pierde menos del 5 % de la velocidad', () => {
    expect(hitWall(10).firstSpeed).toBeGreaterThan(25 * 0.95);
  });
  it('un choque de frente sí frena', () => {
    expect(hitWall(90).firstSpeed).toBeLessThan(25 * 0.5);
  });
  it('el borde del kart toca la cara interior del muro visible (±0,2 m)', () => {
    const { contactLateral } = hitWall(45);
    const sm = track.samples[branchSampleAt(track.branches[0], 1850)];
    expect(Math.abs(Math.abs(contactLateral) + KART_HALF_W - (sm.w / 2 + SHOULDER_W))).toBeLessThan(0.2);
  });
  it('fuera de la Pista el tope es ~78 % del crucero', () => {
    expect(kartConfig.offTrackMaxSpeed / (kartConfig.accel / kartConfig.drag)).toBeGreaterThan(0.75);
    expect(kartConfig.offTrackMaxSpeed / (kartConfig.accel / kartConfig.drag)).toBeLessThan(0.82);
  });
});

describe('B-02d: sin despegues no buscados', () => {
  it('una vuelta por el centro de la principal no despega nunca', () => {
    const k = createKart(track);
    let air = 0;
    let lastS = 0;
    for (let t = 0; t < 60 * 140; t++) {
      const sp = Math.hypot(k.vx, k.vz);
      const tp = sampleAhead(track, k.branch, k.trackHint, 10 + 0.4 * sp, 0, false);
      let d = Math.atan2(tp.x - k.x, tp.z - k.z) - k.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const a = sampleAhead(track, k.branch, k.trackHint, 15, 0);
      const b = sampleAhead(track, k.branch, k.trackHint, 25, 0);
      const kap = Math.abs(Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz)) / 10;
      const vmax = kap > 1e-3 ? kartConfig.steerRate / (kap + (kartConfig.steerRate * (1 - kartConfig.steerAtMax)) / kartConfig.maxSpeed) : 99;
      stepKart(k, { throttle: sp < vmax ? 1 : 0, brake: sp > vmax * 1.08 ? 1 : 0, steer: Math.max(-1, Math.min(1, d * 2.2 * (0.5 + sp / 40))), drift: false, item: false }, track, kartConfig, STEP_SECONDS);
      if (k.airborne) air++;
      const q = queryTrack(track, k.x, k.z, k.trackHint, k.branch, k.y);
      if (lastS > 1900 && q.s < 60) break;
      lastS = q.s;
    }
    expect(air).toBe(0);
  });
});

describe('B-02d: brasero', () => {
  it('chocar el poste desde la izquierda o la derecha desvía el rumbo a lados distintos', () => {
    const gal = track.branches.findIndex((b) => b.id === 'galeria');
    const post = track.gores.find((g) => g.kind === 'post')!.pts[0];
    const turn = (off: number): number => {
      const br = track.branches[gal];
      let i = 0;
      br.samples.forEach((sm, j) => { if (Math.hypot(sm.x - post.x, sm.z - post.z) < Math.hypot(br.samples[i].x - post.x, br.samples[i].z - post.z)) i = j; });
      const sm = br.samples[i - 8];
      const k = createKart(track);
      const lat = (post.x - br.samples[i].x) * br.samples[i].tz - (post.z - br.samples[i].z) * br.samples[i].tx + off; // el poste no está en el eje
      Object.assign(k, { x: sm.x + sm.tz * lat, z: sm.z - sm.tx * lat, y: sm.y, groundY: sm.y, branch: gal, trackHint: i - 8, safeBranch: gal, safeIndex: i - 8, heading: Math.atan2(sm.tx, sm.tz), vx: sm.tx * 20, vz: sm.tz * 20 });
      const h0 = k.heading;
      for (let t = 0; t < 30; t++) stepKart(k, NO, track, kartConfig, STEP_SECONDS);
      return Math.atan2(Math.sin(k.heading - h0), Math.cos(k.heading - h0));
    };
    const a = turn(0.5);
    const b = turn(-0.5);
    expect(a * b).toBeLessThan(0);
  });
});

describe('B-02d: Bots', () => {
  afterEach(() => {
    botConfig.difficulty = 'normal';
  });
  it('los Bots fáciles completan 3 semillas sin caer al foso y casi sin salir de la Pista', () => {
    for (const seed of [1, 2, 3]) {
      botConfig.difficulty = 'easy';
      const st = createSimState(track, 8, seed, Array(8).fill(true));
      let resp = 0;
      let off = 0;
      let steps = 0;
      const prev = st.karts.map(() => 0);
      for (let t = 0; t < 60 * 200; t++) {
        stepSim(st, STEP_SECONDS);
        if (st.race.phase !== 'racing') continue;
        st.karts.forEach((k, i) => {
          steps++;
          if (k.offTrack) off++;
          if (k.respawnTime > 0 && prev[i] === 0) resp++;
          prev[i] = k.respawnTime;
        });
      }
      expect(resp).toBe(0);
      expect(off / steps).toBeLessThan(0.05);
    }
  }, 120000);
});
