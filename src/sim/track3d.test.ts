import { describe, expect, it } from 'vitest';
import testLoop from '../tracks/test-loop.json';
import { getTrack } from '../tracks';
import { buildTrack, queryTrack } from './track';
import { createKart, NO_INPUT, stepKart } from './kart';
import type { KartState } from './kart';
import { kartConfig } from './kartConfig';
import { createSimState, stepSim } from './loop';
import { botConfig } from './bot';
import { stepItems, NUT_HEIGHT } from './items';
import { advanceRacer, createRacer } from './race';

const DT = 1 / 60;
const track = getTrack('nave-quemada');
const routeIndex = (id: string): number => track.branches.findIndex((b) => b.id === id);

// Kart sobre la rama `branch`, en la muestra `index`, mirando adelante a `speed` m/s.
function kartOn(branch: number, index: number, speed: number): KartState {
  const sm = track.branches[branch].samples[index];
  const k = createKart(track);
  Object.assign(k, { x: sm.x, z: sm.z, y: sm.y, groundY: sm.y, branch, trackHint: index, safeBranch: branch, safeIndex: index });
  k.heading = Math.atan2(sm.tx, sm.tz);
  k.vx = sm.tx * speed;
  k.vz = sm.tz * speed;
  return k;
}

// Rosetón: sostiene la velocidad hasta el despegue, y suelta (sin control) hasta aterrizar o reaparecer.
function jump(speed: number): KartState {
  const k = kartOn(routeIndex('roseton'), 3, speed);
  const sm = (): { tx: number; tz: number } => track.branches[k.branch].samples[k.trackHint];
  for (let i = 0; i < 60 * 8; i++) {
    if (!k.airborne) {
      k.vx = sm().tx * speed;
      k.vz = sm().tz * speed;
    }
    stepKart(k, NO_INPUT, track, kartConfig, DT);
    if (k.respawnTime > 0 || (k.airTime > 0.3 && !k.airborne)) break;
  }
  return k;
}

describe('Pista formato 2', () => {
  it('arma la rama principal, las dos rutas B, los pads y las Cajas de las zonas', () => {
    expect(track.branches.map((b) => b.id)).toEqual(['main', 'roseton', 'galeria']);
    expect(track.length).toBeCloseTo(1961.7, 0);
    expect(track.pads).toHaveLength(5);
    expect(track.itemSpots).toHaveLength(21); // 4 zonas de 5 + la caja arriesgada
    expect(track.checkpoints).toHaveLength(9);
    expect(Math.max(...track.samples.map((s) => s.y))).toBeCloseTo(21.5, 0);
  });

  it('la altura del suelo sigue el peralte: el borde bajo es el del lado del peralte', () => {
    const i = track.samples.findIndex((s) => s.s > 370); // ábside, peralte -40 (baja el borde derecho)
    const sm = track.samples[i];
    const right = queryTrack(track, sm.x - sm.tz * 6, sm.z + sm.tx * 6, i);
    const left = queryTrack(track, sm.x + sm.tz * 6, sm.z - sm.tx * 6, i);
    expect(right.lateral).toBeCloseTo(-6, 0);
    expect(right.y).toBeLessThan(left.y - 5);
  });

  it('en el cruce del ábside el kart de arriba (puente) no cae a la recta de abajo', () => {
    const k = kartOn(0, track.samples.findIndex((s) => s.s > 500), 30);
    let minY = Infinity;
    for (let i = 0; i < 60 * 2; i++) {
      const sm = track.samples[k.trackHint];
      k.vx = sm.tx * 30;
      k.vz = sm.tz * 30;
      stepKart(k, NO_INPUT, track, kartConfig, DT);
      if (track.samples[k.trackHint].s > 540 && track.samples[k.trackHint].s < 556) minY = Math.min(minY, k.y);
      expect(k.respawnTime).toBe(0);
    }
    expect(minY).toBeGreaterThan(8.5);
  });

  it('un Bot sube y baja el cerro y pasa el puente sin despegar ni caerse', () => {
    botConfig.difficulty = 'normal';
    const st = createSimState(track, 1, 7, [true]);
    const k = st.karts[0];
    let airBetween = 0;
    let top = 0;
    for (let i = 0; i < 60 * 40; i++) {
      stepSim(st, DT);
      const s = queryTrack(track, k.x, k.z, k.trackHint, k.branch).s;
      if (s > 440 && s < 1100 && k.airborne) airBetween++;
      if (s > 440 && s < 1100) top = Math.max(top, k.y);
      expect(k.respawnTime).toBe(0);
    }
    expect(top).toBeGreaterThan(20); // llegó a la cresta
    expect(airBetween).toBe(0);
  });

  it('el salto del rosetón a 33 m/s aterriza en la zona con Mini-turbo; a 20 m/s cae al foso y reaparece', () => {
    const ok = jump(33);
    const route = track.branches[routeIndex('roseton')];
    expect(ok.respawnTime).toBe(0);
    expect(ok.airborne).toBe(false);
    expect(ok.y).toBeCloseTo(4.14, 1); // plataforma de aterrizaje
    const landed = route.samples[ok.trackHint].s;
    expect(landed).toBeGreaterThan(94);
    expect(landed).toBeLessThan(128);
    expect(ok.boostTimeLeft).toBeGreaterThan(0); // aterrizaje limpio

    const fall = jump(20);
    expect(fall.respawnTime).toBeGreaterThan(0);
    expect(fall.branch).toBe(routeIndex('roseton'));
    expect(route.samples[fall.trackHint].s).toBeLessThan(10); // vuelve al principio de la ruta, con carrerilla
    expect(Math.hypot(fall.vx, fall.vz)).toBe(0);
  });

  it('el pad de turbo da Mini-turbo nivel 2 y en el aire no cuenta', () => {
    const pad = track.pads[0];
    const k = kartOn(0, queryTrack(track, pad.x, pad.z).index, 20);
    Object.assign(k, { x: pad.x, z: pad.z, y: pad.y });
    stepKart(k, NO_INPUT, track, kartConfig, DT);
    expect(k.airborne).toBe(false);
    expect(k.boostTimeLeft).toBeGreaterThanOrEqual(kartConfig.boostTime[1] - 2 * DT);
    const air = kartOn(0, queryTrack(track, pad.x, pad.z).index, 20);
    Object.assign(air, { x: pad.x, z: pad.z, y: pad.y + 3, airborne: true, vy: 1 });
    stepKart(air, NO_INPUT, track, kartConfig, DT);
    expect(air.boostTimeLeft).toBe(0);
  });

  it('la bifurcación: yendo recto el kart pasa a la ruta B; doblando sigue en la principal', () => {
    const roseton = track.branches[routeIndex('roseton')];
    const fork = track.samples[Math.round(roseton.from) + 5];
    expect(queryTrack(track, fork.x, fork.z, Math.round(roseton.from) + 5, 0).branch).toBe(0);
    const r = roseton.samples[30];
    const q = queryTrack(track, r.x, r.z, Math.round(roseton.from) + 30, 0);
    expect(q.branch).toBe(routeIndex('roseton'));
    expect(q.s).toBeGreaterThan(roseton.from);
    expect(q.s).toBeLessThan(roseton.to);
  });

  it('los checkpoints del formato 2 definen la vuelta (9 sectores)', () => {
    const r = createRacer();
    const L = track.length;
    r.prevS = L - 5;
    r.behindLine = true;
    // recorrer todas las entradas de sector hacia adelante
    advanceRacer(r, 1, 1, L, track.checkpoints);
    for (let c = 1; c < track.checkpoints.length; c++) advanceRacer(r, track.checkpoints[c] + 1, 2 + c, L, track.checkpoints);
    expect(r.nextCheckpoint).toBe(track.checkpoints.length);
    advanceRacer(r, 1, 20, L, track.checkpoints);
    advanceRacer(r, L - 2, 21, L, track.checkpoints);
    advanceRacer(r, 3, 22, L, track.checkpoints);
    expect(r.lapTimes.length).toBeGreaterThanOrEqual(1);
  });

  it('un Bot completa una vuelta de Nave Quemada sin atascarse ni reaparecer', () => {
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      botConfig.difficulty = difficulty;
      const st = createSimState(track, 1, 3, [true]);
      for (let i = 0; i < 60 * 100 && st.race.racers[0].lapTimes.length < 1; i++) stepSim(st, DT);
      expect(st.race.racers[0].lapTimes.length).toBe(1);
      expect(st.race.racers[0].lapTimes[0]).toBeLessThan(110); // medido tras bajar la velocidad del kart: 91-94 s
    }
    botConfig.difficulty = 'normal';
  });
});

describe('Pista plana (formato 1)', () => {
  it('queda plana: sin altura, sin ramas y sin aire', () => {
    const t = buildTrack(testLoop);
    expect(t.branches).toHaveLength(1);
    expect(t.samples.every((s) => s.y === 0 && s.bank === 0 && s.w === testLoop.width)).toBe(true);
    const st = createSimState(t, 1, 1, [true]);
    for (let i = 0; i < 60 * 30; i++) {
      stepSim(st, DT);
      expect(st.karts[0].airborne).toBe(false);
      expect(st.karts[0].y).toBe(0);
    }
  });
});

describe('Ítems con altura', () => {
  it('una mancha de Aceite en el puente no afecta a un kart que pasa abajo', () => {
    const st = createSimState(track, 2, 1);
    const bridge = track.samples.findIndex((sm) => sm.s > 545);
    const sm = track.samples[bridge];
    // Kart 1 en la recta de abajo, justo bajo el puente (mismo x,z que la muestra del puente, y = 0).
    Object.assign(st.karts[1], { x: sm.x, z: sm.z, y: 0, branch: 0, trackHint: 0 });
    st.objects.push({ kind: 'oil', x: sm.x, z: sm.z, heading: 0, owner: 0, life: 20, speed: 0, bounces: 0, id: 1, y: sm.y, branch: 0, index: bridge });
    stepItems(st.karts, st.kartItems, st.boxes, st.inputs, [true, true], [0, 1], st.rng, st.objects, st.objectIds, track, DT);
    expect(st.karts[1].spinTime).toBe(0);
    expect(st.objects).toHaveLength(1);
    Object.assign(st.karts[1], { y: sm.y, trackHint: bridge });
    stepItems(st.karts, st.kartItems, st.boxes, st.inputs, [true, true], [0, 1], st.rng, st.objects, st.objectIds, track, DT);
    expect(st.karts[1].spinTime).toBeGreaterThan(0);
  });

  it('la Tuerca va siempre a la misma altura sobre el suelo, también en el cerro', () => {
    const st = createSimState(track, 1, 1);
    const i = track.samples.findIndex((sm) => sm.s > 440);
    const sm = track.samples[i];
    st.objects.push({ kind: 'bolt', x: sm.x, z: sm.z, heading: Math.atan2(sm.tx, sm.tz), owner: 5, life: 8, speed: 30, bounces: 0, id: 1, y: sm.y + NUT_HEIGHT, branch: 0, index: i });
    for (let n = 0; n < 120; n++) {
      stepItems(st.karts, st.kartItems, st.boxes, st.inputs, [false], [0], st.rng, st.objects, st.objectIds, track, DT);
      const o = st.objects[0];
      const q = queryTrack(track, o.x, o.z, o.index, o.branch);
      expect(o.y).toBeCloseTo(q.y + NUT_HEIGHT, 5);
    }
    expect(st.objects[0].y!).toBeGreaterThan(3); // subió la rampa
  });

  it('tras caer al foso, el kart reaparece y sale con la velocidad de la puerta × 1,15', () => {
    const fall = jump(20);
    expect(fall.respawnSpeed).toBeCloseTo(29 * 1.15, 3);
    for (let i = 0; i < 60 * 3 + 2; i++) stepKart(fall, NO_INPUT, track, kartConfig, DT);
    expect(Math.hypot(fall.vx, fall.vz)).toBeGreaterThan(29);
  });
});
