import { describe, expect, it } from 'vitest';
import { createRacer } from '../sim/race';
import { createRaceEvents } from './race-events';
import type { RaceEvent, RaceInput } from './race-events';

const DT = 1 / 60;
function world() {
  const state: RaceInput = {
    phase: 'countdown',
    countdownLeft: 3,
    raceTime: 0,
    racers: [createRacer(), createRacer()],
    focus: 0,
    item: { item: null, roll: 0 },
    boxes: [true],
    boxSpots: [{ x: 0, y: 0, z: 0 }],
    objects: [],
    karts: [0, 20].map((x) => ({ x, y: 0, z: 0, spinning: false, respawning: false })),
  };
  const events = createRaceEvents();
  const log: RaceEvent[] = [];
  const step = (n = 1) => {
    let cue = events.update(state, DT, (e) => log.push(e));
    while (--n > 0) cue = events.update(state, DT, (e) => log.push(e));
    return cue;
  };
  const countdown = () => {
    Object.assign(state, { phase: 'countdown', countdownLeft: 3, raceTime: 0 });
    while (state.countdownLeft > DT) {
      step();
      state.countdownLeft -= DT;
    }
    Object.assign(state, { phase: 'racing', countdownLeft: 0 });
    step();
  };
  const kinds = () => log.map((e) => e.kind);
  return { state, events, log, step, countdown, kinds };
}
const bolt = (id: number, heading = 0, x = 3) => ({ kind: 'bolt' as const, x, z: 0, heading, owner: 0, life: 8, speed: 30, bounces: 0, id });

describe('eventos de Carrera', () => {
  it('un golpe por luz y uno al largar', () => {
    const w = world();
    w.countdown();
    w.step(30);
    expect(w.kinds()).toEqual(['light', 'light', 'light', 'go']);
  });

  it('uno por vuelta, aviso de última vuelta una vez y remate con el puesto', () => {
    const w = world();
    w.countdown();
    w.log.length = 0;
    const me = w.state.racers[0];
    for (let lap = 1; lap <= 3; lap++) {
      me.lapTimes = [...me.lapTimes, 60];
      me.finished = lap === 3;
      w.state.raceTime = lap * 60;
      const cue = w.step(10);
      expect(cue.lastLap).toBe(lap >= 2);
    }
    expect(w.kinds()).toEqual(['lap', 'lastLap', 'finish']);
    expect(w.log[2].n).toBe(1);
    expect(w.step().mode).toBe('calm');
  });

  it('uno por Ítem: Caja, sorteo, resultado, tiro, rebote e impacto', () => {
    const w = world();
    w.countdown();
    w.log.length = 0;
    w.state.boxes = [false];
    w.state.item = { item: null, roll: 1 };
    w.step(20);
    w.state.item = { item: 'bolt', roll: 0 };
    w.step(20);
    w.state.item = { item: null, roll: 0 };
    w.state.objects = [bolt(1)];
    w.step(5);
    w.state.objects = [bolt(1, 2)];
    w.step(5);
    w.state.objects = [];
    w.step();
    w.state.karts = [w.state.karts[0], { ...w.state.karts[1], x: 3, spinning: true }];
    w.step(30);
    expect(w.kinds()).toEqual(['roll', 'box', 'got', 'throw', 'bounce', 'nutHit']);
    expect(w.log[1].own).toBe(true);
    expect(w.log[5].own).toBe(false);
  });

  it('un objeto que vence no suena como impacto', () => {
    const w = world();
    w.countdown();
    w.state.objects = [{ ...bolt(1), kind: 'oil', speed: 0 }];
    w.step();
    w.log.length = 0;
    w.state.objects = [];
    w.step(30);
    expect(w.log).toEqual([]);
  });

  it('ninguno al entrar tarde como Espectador', () => {
    const w = world();
    Object.assign(w.state, { phase: 'racing', countdownLeft: 0, raceTime: 80, boxes: [false], objects: [bolt(7)], item: { item: null, roll: 0.5 } });
    w.state.racers[0].lapTimes = [40, 40];
    const cue = w.step(10);
    expect(w.log).toEqual([]);
    expect(cue).toEqual({ mode: 'race', lastLap: true });
  });

  it('ninguno al reiniciar, salvo las luces de la cuenta nueva', () => {
    const w = world();
    w.countdown();
    w.state.objects = [bolt(1)];
    w.state.boxes = [false];
    w.state.racers[0].lapTimes = [40];
    w.state.raceTime = 45;
    w.step(5);
    w.log.length = 0;
    w.state.objects = [];
    w.state.boxes = [true];
    w.state.racers[0].lapTimes = [];
    w.countdown();
    expect(w.kinds()).toEqual(['light', 'light', 'light', 'go']);
    expect(w.step().lastLap).toBe(false);
  });
});
