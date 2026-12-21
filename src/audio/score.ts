// Partitura y secuenciador de la música de Carrera (S-02). Puro: sin Web Audio. Composición original en re menor
// natural (re mi fa sol la si bemol do).

export const MINOR_SCALE = [2, 4, 5, 7, 9, 10, 0]; // clases de altura MIDI de re menor natural
export const STEPS = 16; // semicorcheas por compás

export type Instrument = 'organ' | 'lead' | 'choir' | 'bass' | 'brass' | 'kick' | 'snare' | 'anvil' | 'hat' | 'tom' | 'crash';
export const DRUMS: readonly Instrument[] = ['kick', 'snare', 'anvil', 'hat', 'tom', 'crash'];
export interface Note {
  step: number; // 0..15
  inst: Instrument;
  midi: number; // en la percusión no se usa (0)
  len: number; // en semicorcheas
  vel: number; // 0..1
}
export type Piece = 'theme' | 'grid' | 'calm';

// Acordes: bajo (octava 2) y tres voces (octava 3-4).
const CHORDS = {
  Dm: [38, 50, 53, 57],
  Bb: [34, 50, 53, 58],
  C: [36, 52, 55, 60],
  Gm: [31, 50, 55, 58],
  Am: [33, 52, 57, 60],
  F: [41, 53, 57, 60],
};
type Chord = keyof typeof CHORDS;
type Line = [step: number, midi: number, len: number][];

// Tema: dos frases de 8 compases que comparten el arranque.
const HEAD: Line[] = [
  [[0, 74, 3], [3, 74, 3], [6, 77, 2], [8, 76, 4], [12, 72, 4]],
  [[0, 74, 6], [6, 69, 2], [8, 74, 2], [10, 76, 2], [12, 77, 4]],
  [[0, 77, 3], [3, 77, 3], [6, 79, 2], [8, 77, 4], [12, 74, 4]],
  [[0, 76, 6], [6, 72, 2], [8, 79, 4], [12, 76, 4]],
];
const THEME: Line[] = [
  ...HEAD,
  [[0, 81, 6], [6, 77, 2], [8, 74, 8]],
  [[0, 81, 3], [3, 82, 3], [6, 81, 2], [8, 77, 8]],
  [[0, 79, 4], [4, 82, 4], [8, 81, 4], [12, 79, 4]],
  [[0, 76, 8], [8, 72, 4], [12, 76, 4]],
  ...HEAD,
  [[0, 79, 3], [3, 79, 3], [6, 82, 2], [8, 86, 8]],
  [[0, 82, 4], [4, 81, 4], [8, 77, 4], [12, 74, 4]],
  [[0, 76, 3], [3, 79, 3], [6, 81, 2], [8, 84, 4], [12, 81, 4]],
  [[0, 81, 12], [12, 76, 4]],
];
const THEME_CHORDS: Chord[] = ['Dm', 'Dm', 'Bb', 'C', 'Dm', 'Dm', 'Gm', 'Am', 'Dm', 'Dm', 'Bb', 'C', 'Gm', 'Bb', 'Am', 'Am'];
const BREATH_CHORDS: Chord[] = ['Gm', 'Gm', 'Dm', 'Dm', 'Bb', 'F', 'Am', 'Am'];
const BREATH: Line = [[0, 70, 8], [8, 67, 8], [16, 69, 16], [32, 70, 8], [40, 72, 8], [48, 69, 16]]; // 4 compases, se repite
const RISE_CHORDS: Chord[] = ['Dm', 'Dm', 'Bb', 'Bb', 'C', 'C', 'Am', 'Am'];
const CALM_CHORDS: Chord[] = ['Dm', 'Bb', 'F', 'C'];

export type Section = 'theme' | 'breath' | 'rise' | 'climax';
export const SECTIONS: readonly [Section, number][] = [['theme', 16], ['breath', 8], ['rise', 8], ['climax', 16]];
export const LOOP_BARS = SECTIONS.reduce((a, s) => a + s[1], 0);

export function sectionOf(bar: number): { name: Section; at: number; length: number } {
  let at = ((bar % LOOP_BARS) + LOOP_BARS) % LOOP_BARS;
  for (const [name, length] of SECTIONS) {
    if (at < length) return { name, at, length };
    at -= length;
  }
  return { name: 'theme', at: 0, length: 16 };
}

// Notas de un compás. `intensity` 1 = última vuelta (una capa más de percusión). `low` = calidad baja, menos voces.
export function barNotes(piece: Piece, bar: number, intensity = 0, low = false): Note[] {
  const out: Note[] = [];
  const add = (step: number, inst: Instrument, midi: number, len: number, vel: number): void => {
    out.push({ step, inst, midi, len, vel });
  };
  const hit = (inst: Instrument, steps: number[], vel: number): void => steps.forEach((s) => add(s, inst, 0, 1, vel));
  const pad = (chord: Chord, inst: Instrument, vel: number, len = STEPS, octave = 0): void => {
    const notes = CHORDS[chord].slice(1);
    for (const m of low ? [notes[0], notes[2]] : notes) add(0, inst, m + octave, len, vel);
  };

  if (piece === 'grid') {
    // Colchón del semáforo: órgano grave y coro, sin pulso.
    add(0, 'organ', 38, STEPS, 0.9);
    add(0, 'organ', 50, STEPS, 0.6);
    add(0, 'organ', 57, STEPS, 0.45);
    if (!low) add(0, 'choir', 62, STEPS, 0.45);
    return out;
  }
  if (piece === 'calm') {
    const chord = CALM_CHORDS[bar % CALM_CHORDS.length];
    add(0, 'organ', CHORDS[chord][0] + 12, STEPS, 0.6);
    pad(chord, 'organ', 0.35);
    add(0, 'choir', CHORDS[chord][3] + 12, STEPS, 0.4);
    return out;
  }

  const { name, at, length } = sectionOf(bar);
  const chord = (name === 'breath' ? BREATH_CHORDS : name === 'rise' ? RISE_CHORDS : THEME_CHORDS)[at];
  const root = CHORDS[chord][0];
  const lastOfPhrase = at % 8 === 7;

  if (name === 'theme' || name === 'climax') {
    pad(chord, 'organ', 0.42);
    for (const [s, m, len] of THEME[at]) {
      add(s, 'lead', m, len, 0.75);
      if (name === 'climax' && !low) add(s, 'brass', m - 24, Math.min(len, 6), 0.5);
    }
    if (name === 'climax' || at >= 8) add(0, 'choir', CHORDS[chord][2] + 12, STEPS, 0.55);
    for (let s = 0; s < STEPS; s += 2) add(s, 'bass', s % 8 === 6 ? root + 12 : root, 2, s % 4 === 0 ? 0.9 : 0.65);
    hit('kick', [0, 4, 8, 12], 1);
    if (at % 2) hit('kick', [14], 0.7);
    hit('anvil', [4, 12], 0.7);
    hit('snare', [4, 12], 0.55);
    hit('hat', low ? [2, 6, 10, 14] : [0, 2, 3, 6, 8, 10, 11, 14], 0.45);
    if (at === 0) hit('crash', [0], 0.8);
    if (at % 8 === 0) add(0, 'brass', CHORDS[chord][1], 6, 0.7);
    if (lastOfPhrase) hit('tom', [10, 12, 13, 14, 15], 0.7);
  } else if (name === 'breath') {
    pad(chord, 'organ', 0.5);
    add(0, 'choir', CHORDS[chord][3], STEPS, 0.8);
    if (!low) add(0, 'choir', CHORDS[chord][1], STEPS, 0.6);
    add(0, 'bass', root, 12, 0.6);
    for (const [s, m, len] of BREATH) if (Math.floor(s / STEPS) === at % 4) add(s % STEPS, 'lead', m, len, 0.45);
    hit('kick', [0, 10], 0.7);
    hit('anvil', [8], 0.45);
    hit('hat', [4, 12], 0.3);
    if (lastOfPhrase) hit('tom', [12, 14], 0.6);
  } else {
    // Subida: arpegio que trepa, percusión que se va cerrando y redoble al final.
    const k = at / (length - 1);
    pad(chord, 'organ', 0.3 + 0.2 * k);
    const up = [...CHORDS[chord].slice(1), ...CHORDS[chord].slice(1).map((m) => m + 12)];
    for (let s = 0; s < STEPS; s += 2) add(s, 'lead', up[(s / 2 + Math.floor(at / 2)) % up.length] + 12, 2, 0.35 + 0.35 * k);
    if (at >= 4) add(0, 'choir', CHORDS[chord][2] + 12, STEPS, 0.4 + 0.4 * k);
    for (let s = 0; s < STEPS; s += 2) add(s, 'bass', root, 2, 0.55 + 0.35 * k);
    hit('kick', at >= 4 ? [0, 4, 8, 12] : [0, 8], 0.9);
    hit('anvil', [12], 0.4 + 0.4 * k);
    hit('hat', low || at < 4 ? [0, 4, 8, 12] : [0, 2, 4, 6, 8, 10, 12, 14], 0.3 + 0.2 * k);
    if (at === 6) hit('snare', [0, 4, 8, 10, 12, 14], 0.5);
    if (at === 7) hit('snare', low ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 2, 4, 6, 8, 9, 10, 11, 12, 13, 14, 15], 0.65);
  }

  if (intensity > 0) {
    hit('anvil', low ? [2, 10] : [2, 7, 10, 15], 0.4);
    hit('tom', low ? [6, 14] : [3, 6, 11, 14], 0.45);
  }
  return out;
}

// ---- secuenciador ----------------------------------------------------------------------------------------

export interface Tempo {
  bpm: number;
  lastLapBpm: number;
}

// Reloj de semicorcheas con anticipación: `pump` agenda todo lo que empieza antes de `until`. Si el hilo se atrasó,
// corre la línea de tiempo en vez de saltear: ningún compás se pierde ni se repite. La intensidad entra en un compás.
export function createSequencer(start: number, tempo: Tempo) {
  let time = start;
  let bar = 0;
  let step = 0;
  let wanted = 0;
  let intensity = 0;
  return {
    get intensity(): number {
      return intensity;
    },
    setIntensity(i: number): void {
      wanted = i;
    },
    pump(now: number, until: number, emit: (bar: number, step: number, time: number, intensity: number, stepTime: number) => void): void {
      if (time < now) time = now + 0.02;
      while (time < until) {
        if (step === 0) intensity = wanted;
        const length = 60 / Math.max(40, intensity > 0 ? tempo.lastLapBpm : tempo.bpm) / 4;
        emit(bar, step, time, intensity, length);
        time += length;
        if (++step === STEPS) {
          step = 0;
          bar++;
        }
      }
    },
  };
}
export type Sequencer = ReturnType<typeof createSequencer>;
