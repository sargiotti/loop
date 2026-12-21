import { describe, expect, it } from 'vitest';
import { barNotes, createSequencer, DRUMS, LOOP_BARS, MINOR_SCALE, sectionOf, SECTIONS, STEPS } from './score';

const tempo = { bpm: 156, lastLapBpm: 166 };

// Corre el secuenciador en tandas como las del juego; `at` cambia la intensidad y `stall` atrasa el hilo.
function run(seconds: number, lastLapAt = Infinity, stall: [number, number] = [Infinity, 0]) {
  const seq = createSequencer(0, tempo);
  const out: { bar: number; step: number; time: number; intensity: number }[] = [];
  for (let now = 0; now < seconds; now += 0.06) {
    if (now >= stall[0] && now < stall[0] + stall[1]) continue;
    if (now >= lastLapAt) seq.setIntensity(1);
    seq.pump(now, now + 0.3, (bar, step, time, intensity) => out.push({ bar, step, time, intensity }));
  }
  return out;
}

describe('secuenciador', () => {
  it('ningún compás salteado ni repetido, también con el hilo atrasado', () => {
    for (const out of [run(90), run(90, Infinity, [20, 3])]) {
      out.forEach((s, i) => {
        expect(s.bar * STEPS + s.step).toBe(i);
        if (i) expect(s.time).toBeGreaterThan(out[i - 1].time);
      });
    }
  });

  it('la última vuelta cambia de intensidad una sola vez, al empezar un compás', () => {
    const out = run(60, 30);
    const changes = out.filter((s, i) => i && s.intensity !== out[i - 1].intensity);
    expect(changes).toHaveLength(1);
    expect(changes[0].step).toBe(0);
    expect(changes[0].time).toBeLessThan(32);
  });
});

describe('partitura', () => {
  it('dura 60 s o más antes de repetirse y tiene al menos 3 secciones', () => {
    expect((LOOP_BARS * 4 * 60) / tempo.bpm).toBeGreaterThanOrEqual(60);
    expect(SECTIONS.length).toBeGreaterThanOrEqual(3);
    expect(sectionOf(LOOP_BARS)).toEqual(sectionOf(0));
  });

  it('todas las notas están en re menor, ningún compás queda vacío y la calidad baja usa menos', () => {
    let full = 0;
    let low = 0;
    for (const piece of ['theme', 'grid', 'calm'] as const) {
      for (let bar = 0; bar < LOOP_BARS; bar++) {
        const notes = barNotes(piece, bar, 1);
        expect(notes.some((n) => !DRUMS.includes(n.inst))).toBe(true);
        for (const n of notes) {
          expect(n.step).toBeLessThan(STEPS);
          if (!DRUMS.includes(n.inst)) expect(MINOR_SCALE).toContain(n.midi % 12);
        }
        full += notes.length;
        low += barNotes(piece, bar, 1, true).length;
      }
    }
    expect(low).toBeLessThan(full * 0.85);
  });

  it('la última vuelta suma percusión', () => {
    expect(barNotes('theme', 0, 1).length).toBeGreaterThan(barNotes('theme', 0, 0).length);
  });
});
