// Partituras de la música del golf (G-04, G-19, G-23 y G-25). Puro: sin Web Audio. Composiciones originales.
// Las tres de la playa son de la misma familia: un motivo corto que se repite (golpes en 0, 3 y 6) y vuelve con otro instrumento.
import { rng } from '../audio/synth';

export const STEPS = 16; // semicorcheas por compás
export type Inst = 'keys' | 'guitar' | 'uke' | 'pad' | 'bass' | 'marimba' | 'steel' | 'flute' | 'kalimba' | 'felt' | 'bell' | 'kick' | 'snare' | 'rim' | 'hat' | 'shaker' | 'sleigh';
export interface Note {
  step: number; // 0..15
  inst: Inst;
  midi: number; // en la percusión, 0
  len: number; // en semicorcheas
  vel: number; // 0..1
  late: number; // s de atraso: nadie toca clavado a la grilla
}
export type PieceId = 'hamaca' | 'orilla' | 'marea' | 'faroles' | 'aurora' | 'nubes';
export interface Piece {
  bpm: number;
  swing: number; // cuánto se atrasa cada segunda semicorchea, en semicorcheas
  bars: number; // lo que dura antes de repetirse
  bar(i: number): Note[];
}
// Acorde: bajo y voces, en MIDI. Las voces se mueven lo menos posible de un acorde al otro.
type Chord = readonly [bass: number, ...voices: number[]];
type Line = readonly (readonly [step: number, midi: number, len: number])[];

function writer(i: number) {
  const out: Note[] = [];
  const r = rng(977 + i * 131);
  const add = (step: number, inst: Inst, midi: number, len: number, vel: number, late = 0): void => {
    out.push({ step, inst, midi, len, vel: vel * (1 + r() * 0.09), late: Math.max(0, late + 0.007 + r() * 0.007) });
  };
  return {
    out,
    add,
    // Las voces entran apenas una detrás de otra, como una mano de verdad.
    strum(step: number, inst: Inst, voices: readonly number[], len: number, vel: number, gap = 0.011): void {
      voices.forEach((m, k) => add(step, inst, m, len, vel * (k === voices.length - 1 ? 1 : 0.82), k * gap));
    },
    line(inst: Inst, notes: Line | undefined, vel: number, up = 0): void {
      notes?.forEach(([s, m, len]) => add(s, inst, m + up, len, vel * (s % 4 ? 0.88 : 1), 0.012));
    },
    hits(inst: Inst, steps: readonly number[], vel: number, late = 0): void {
      for (const s of steps) add(s, inst, 0, 1, vel, late);
    },
  };
}

// ---- Hamaca: fa mayor. Lo-fi de siesta: piano eléctrico, ukelele a contratiempo y marimba ----------------------
const H = {
  a: [
    [[34, 62, 65, 69, 72]], [[33, 60, 64, 67, 72]], [[43, 58, 62, 65, 69]], [[41, 57, 60, 64, 67]],
    [[34, 57, 60, 62, 65]], [[33, 55, 60, 64, 67], [38, 54, 60, 63, 69]], [[43, 53, 58, 62, 69]], [[36, 58, 62, 65, 69], [36, 58, 61, 64, 69]],
  ] as Chord[][],
  b: [
    [[38, 53, 57, 60, 64]], [[43, 53, 57, 59, 64]], [[43, 53, 58, 62, 65]], [[36, 55, 58, 62, 65]],
    [[33, 55, 60, 64, 67]], [[38, 57, 60, 62, 65]], [[34, 57, 60, 62, 65]], [[36, 58, 62, 64, 69]],
  ] as Chord[][],
  tune: [
    [[2, 72, 2], [4, 74, 2], [6, 77, 3], [10, 81, 3], [14, 79, 2]], [[0, 79, 3], [4, 76, 2], [6, 72, 7]],
    [[2, 70, 2], [4, 72, 2], [6, 74, 3], [10, 77, 3], [14, 74, 2]], [[0, 72, 3], [4, 69, 2], [6, 67, 7]],
    [[2, 72, 2], [4, 74, 2], [6, 77, 3], [10, 81, 3], [14, 79, 2]], [[0, 79, 3], [4, 76, 3], [8, 75, 3], [12, 72, 3]],
    [[2, 70, 2], [4, 72, 2], [6, 74, 3], [10, 77, 2], [12, 74, 2], [14, 72, 2]], [[0, 69, 3], [4, 72, 2], [6, 67, 8]],
  ] as Line[],
  bridge: [
    [[0, 76, 6], [8, 77, 2], [10, 76, 6]], [[0, 74, 8], [10, 71, 3], [13, 69, 3]], [[0, 70, 6], [8, 69, 2], [10, 70, 2], [12, 74, 4]], [[0, 72, 12]],
    [[2, 72, 2], [4, 76, 4], [8, 79, 6]], [[0, 77, 4], [4, 76, 2], [6, 72, 8]], [[2, 74, 3], [6, 72, 2], [8, 69, 8]], [[0, 69, 4], [6, 67, 8]],
  ] as Line[],
};
function hamaca(i: number): Note[] {
  const p = writer(i);
  const at = i % 8;
  const part = ['intro', 'tune', 'bridge', 'tune2'][Math.floor(i / 8) % 4];
  const again = i >= 32; // la segunda vuelta la canta otro, para que no canse
  const chords = (part === 'bridge' ? H.b : H.a)[at];
  const groove = at % 2;
  const full = part !== 'intro' || at >= 4;
  chords.forEach((c, k) => {
    const [bass, ...v] = c;
    const from = k * 8;
    if (chords.length === 2) p.strum(from, 'keys', v, 7, 0.6);
    else {
      p.strum(0, 'keys', v, groove ? 6 : 9, 0.6);
      p.strum(groove ? 7 : 10, 'keys', v.slice(1), groove ? 8 : 5, 0.36);
    }
    if (!full) return;
    p.add(from, 'bass', bass, chords.length === 2 ? 6 : 7, 0.85);
    if (chords.length === 1) {
      p.add(groove ? 10 : 8, 'bass', bass, 3, 0.6);
      if (!groove) p.add(14, 'bass', bass + 7 > 46 ? bass - 5 : bass + 7, 2, 0.5);
    }
  });
  // Ukelele a contratiempo, como hamacándose.
  for (const s of [4, 7, 12, 14]) {
    const v = chords[chords.length === 2 && s >= 8 ? 1 : 0].slice(2).map((m) => (m < 64 ? m + 12 : m)).sort((a, b) => a - b);
    p.strum(s, 'uke', s % 4 ? [...v].reverse() : v, 2, s % 4 ? 0.3 : 0.46, 0.013);
  }
  if (part === 'tune') p.line(again ? 'kalimba' : 'marimba', H.tune[at], 0.7);
  if (part === 'bridge') p.line('flute', H.bridge[at], 0.5);
  if (part === 'tune2') {
    p.line('steel', H.tune[at], 0.6);
    p.line('marimba', H.tune[at].filter(([, m]) => m >= 72), 0.36, -12);
  }
  if (full) {
    p.hits('kick', groove ? [0, 7, 10] : [0, 10], 0.8);
    p.hits('snare', [4, 12], 0.5, 0.014);
    if (at === 7) p.hits('snare', [15], 0.22);
    p.hits('hat', [0, 2, 4, 6, 8, 10, 12, 14], 0.36);
    p.hits('hat', groove ? [3, 11] : [15], 0.2);
  }
  return p.out;
}

// ---- Orilla: re mayor. Guitarra criolla con aire de bossa y silbido --------------------------------------------
const O = {
  a: [
    [[38, 54, 61, 64, 69]], [[35, 57, 62, 66, 69]], [[40, 55, 62, 66, 71]], [[33, 55, 61, 64, 71]],
    [[38, 54, 61, 64, 69]], [[43, 54, 59, 62, 69]], [[40, 55, 59, 62, 66], [33, 55, 59, 62, 66]], [[38, 54, 59, 64, 69]],
  ] as Chord[][],
  b: [
    [[43, 54, 59, 62, 69]], [[42, 52, 57, 61, 69]], [[40, 55, 59, 62, 64]], [[38, 54, 57, 61, 64]],
    [[43, 54, 59, 62, 69]], [[43, 58, 62, 64, 67]], [[42, 57, 61, 64, 69], [35, 57, 63, 66, 72]], [[40, 55, 62, 66, 71], [33, 55, 61, 66, 71]],
  ] as Chord[][],
  tune: [
    [[0, 78, 3], [3, 78, 2], [6, 81, 5], [12, 76, 3]], [[0, 78, 3], [3, 76, 3], [6, 74, 9]], [[0, 76, 3], [3, 76, 2], [6, 78, 5], [12, 74, 3]], [[0, 76, 3], [3, 73, 3], [6, 71, 9]],
    [[0, 78, 3], [3, 78, 2], [6, 81, 5], [12, 76, 3]], [[0, 78, 3], [3, 81, 3], [6, 83, 9]], [[0, 81, 3], [3, 78, 3], [6, 76, 5], [12, 74, 3]], [[0, 76, 3], [3, 73, 3], [6, 74, 10]],
  ] as Line[],
  bridge: [
    [[0, 81, 8], [10, 78, 6]], [[0, 76, 5], [6, 73, 8]], [[0, 79, 8], [10, 78, 2], [12, 76, 4]], [[0, 73, 3], [4, 76, 10]],
    [[2, 74, 2], [4, 78, 5], [10, 81, 6]], [[0, 82, 8], [10, 81, 2], [12, 79, 4]], [[0, 78, 6], [8, 75, 4], [12, 78, 4]], [[0, 76, 6], [8, 73, 7]],
  ] as Line[],
};
function orilla(i: number): Note[] {
  const p = writer(i + 400);
  const at = i % 8;
  const part = ['intro', 'tune', 'bridge', 'talk', 'tune'][Math.floor(i / 8) % 5];
  const chords = (part === 'bridge' ? O.b : O.a)[at];
  const comp = at % 2 ? [0, 4, 7, 10, 14] : [0, 3, 6, 10, 13]; // la mano derecha de la guitarra
  comp.forEach((s, k) => {
    const v = chords[chords.length === 2 && s >= 8 ? 1 : 0].slice(1);
    p.strum(s, 'guitar', k % 2 ? v.slice(1) : v, (comp[k + 1] ?? 16) - s, k ? 0.44 : 0.58, 0.014);
  });
  if (part !== 'intro' || at >= 4) {
    const [one, two] = [chords[0][0], chords[chords.length - 1][0]];
    const fifth = (b: number): number => (b + 7 > 46 ? b - 5 : b + 7);
    p.add(0, 'bass', one, 6, 0.8);
    p.add(6, 'bass', chords.length === 2 ? one : fifth(one), 2, 0.5);
    p.add(8, 'bass', two, 5, 0.72);
    p.add(14, 'bass', chords.length === 2 ? two : fifth(two), 2, 0.45);
    p.hits('kick', [0, 6, 8, 14], 0.42);
    p.hits('rim', at % 2 ? [4, 10] : [0, 6, 12], 0.46);
    for (let s = 0; s < STEPS; s++) p.hits('shaker', [s], s % 4 === 0 ? 0.4 : s % 2 ? 0.15 : 0.25);
  }
  if (part === 'tune') p.line('flute', O.tune[at], 0.6);
  if (part === 'bridge') p.line('flute', O.bridge[at], 0.6);
  if (part === 'bridge' || part === 'talk') chords.forEach((c, k) => p.strum(k * 8, 'pad', c.slice(2), 16 / chords.length, 0.5, 0));
  // Vuelta sin silbido: la marimba dice el motivo y la kalimba le contesta.
  if (part === 'talk') p.line(at % 4 < 2 ? 'marimba' : 'kalimba', O.tune[at], 0.6, at % 4 < 2 ? -12 : 0);
  return p.out;
}

// ---- Marea: la bemol mayor. Atardecer: kalimba que va y viene, colchón y piano con sordina ---------------------
const M = {
  a: [
    [37, 56, 60, 63, 65], [39, 58, 63, 65, 67], [36, 55, 58, 63, 67], [41, 56, 60, 63, 65],
    [37, 56, 60, 63, 65], [39, 58, 63, 65, 67], [44, 55, 60, 63, 70], [36, 56, 60, 63, 70],
  ] as Chord[],
  b: [
    [41, 56, 60, 63, 65], [36, 55, 58, 63, 67], [37, 56, 60, 63, 65], [36, 55, 60, 63, 68],
    [34, 56, 61, 65, 68], [39, 56, 61, 65, 70], [44, 60, 63, 67, 70], [39, 56, 61, 65, 68],
  ] as Chord[],
  tune: [
    [[0, 72, 3], [3, 75, 3], [6, 77, 6], [12, 75, 2], [14, 72, 2]], [[0, 70, 3], [3, 75, 3], [6, 79, 10]],
    [[0, 79, 3], [3, 77, 3], [6, 75, 6], [12, 77, 2], [14, 79, 2]], [[0, 80, 6], [6, 79, 2], [8, 75, 8]],
    [[0, 72, 3], [3, 75, 3], [6, 77, 6], [12, 80, 2], [14, 79, 2]], [[0, 79, 3], [3, 77, 3], [6, 75, 6], [12, 77, 4]],
    [[0, 77, 3], [3, 75, 3], [6, 72, 10]], [[4, 70, 2], [6, 72, 2], [8, 75, 8]],
  ] as Line[],
  bridge: [
    [[0, 80, 7], [8, 79, 4], [12, 75, 4]], [[0, 79, 8], [10, 75, 6]], [[0, 77, 7], [8, 75, 4], [12, 72, 4]], [[0, 75, 14]],
    [[0, 73, 4], [4, 77, 4], [8, 80, 8]], [[0, 77, 7], [8, 75, 8]], [[0, 72, 7], [8, 75, 8]], [[0, 73, 7], [8, 70, 8]],
  ] as Line[],
};
const WAVE = [[0, 2, 1, 3, 2, 1, 3, 2], [0, 1, 2, 3, 2, 3, 1, 2]]; // el dibujo de la kalimba, por compás
function marea(i: number): Note[] {
  const p = writer(i + 800);
  const at = i % 8;
  const part = ['intro', 'tune', 'bridge', 'tune2'][Math.floor(i / 8) % 4];
  const [bass, ...v] = (part === 'bridge' ? M.b : M.a)[at];
  p.strum(0, 'pad', v, 16, part === 'intro' ? 0.5 : 0.6, 0);
  WAVE[at % 2].forEach((k, n) => p.add(n * 2, 'kalimba', v[k] + 12, 3, (n % 4 ? 0.3 : 0.44) * (0.85 + 0.15 * Math.sin((n / 8) * Math.PI))));
  if (part !== 'intro' || at >= 4) {
    p.add(0, 'bass', bass, 10, 0.75);
    p.add(at % 2 ? 10 : 11, 'bass', bass, at % 2 ? 6 : 5, 0.5);
  }
  if (part === 'tune' || part === 'tune2') p.line('felt', M.tune[at], 0.66);
  if (part === 'tune2') {
    p.line('flute', M.tune[at], 0.3);
    p.strum(0, 'guitar', v, 8, 0.4, 0.03);
    p.strum(8, 'guitar', v.slice(1), 8, 0.3, 0.03);
  }
  if (part === 'bridge') {
    p.line('felt', M.bridge[at], 0.66);
    p.strum(0, 'keys', v.slice(0, 3), 14, 0.34);
  }
  if (part !== 'intro' && (part !== 'tune' || at >= 4)) {
    p.hits('kick', at % 2 ? [0, 9] : [0], 0.6);
    p.hits('rim', [8], 0.4, 0.012);
    p.hits('shaker', part === 'tune2' ? [0, 2, 4, 6, 8, 10, 12, 14] : [2, 6, 10, 14], 0.22);
  }
  return p.out;
}

// ---- Faroles: sol mayor, casi toda en cinco notas. Atardecer en el cañón: guitarra punteada, flauta que pregunta y kalimba que contesta ----
const F = {
  a: [
    [[36, 59, 62, 64, 67]], [[35, 57, 62, 66, 69]], [[40, 55, 59, 62, 67]], [[38, 57, 59, 64, 66]],
    [[36, 59, 62, 64, 67]], [[35, 57, 62, 66, 69]], [[33, 55, 60, 64, 71]], [[38, 55, 60, 64, 69], [38, 54, 60, 64, 69]],
  ] as Chord[][],
  b: [
    [[40, 55, 59, 62, 67]], [[37, 55, 59, 64, 69]], [[36, 55, 60, 64, 67]], [[35, 54, 57, 62, 66]],
    [[33, 55, 60, 64, 67]], [[35, 57, 62, 66, 69]], [[36, 59, 62, 64, 67]], [[38, 55, 60, 64, 69], [38, 54, 60, 62, 69]],
  ] as Chord[][],
  tune: [
    [[4, 71, 2], [6, 74, 2], [8, 76, 5], [14, 74, 2]], [[0, 78, 3], [3, 76, 3], [6, 74, 8]], [[4, 71, 2], [6, 74, 2], [8, 79, 5], [14, 78, 2]], [[0, 76, 3], [3, 74, 3], [6, 69, 8]],
    [[4, 71, 2], [6, 74, 2], [8, 76, 3], [11, 79, 3], [14, 81, 2]], [[0, 83, 5], [6, 81, 2], [8, 78, 6]], [[0, 76, 3], [3, 79, 3], [6, 76, 2], [8, 74, 3], [12, 71, 3]], [[0, 72, 3], [3, 71, 3], [6, 69, 9]],
  ] as Line[],
  bridge: [
    [[0, 79, 6], [6, 78, 2], [8, 76, 7]], [[0, 76, 4], [4, 73, 4], [8, 71, 7]], [[0, 74, 6], [6, 72, 2], [8, 71, 4], [12, 67, 4]], [[2, 69, 3], [6, 74, 9]],
    [[0, 76, 6], [6, 74, 2], [8, 72, 4], [12, 76, 4]], [[0, 78, 6], [6, 76, 2], [8, 74, 7]], [[0, 79, 4], [4, 78, 4], [8, 76, 4], [12, 74, 4]], [[0, 76, 5], [6, 74, 2], [8, 72, 3], [12, 69, 4]],
  ] as Line[],
};
const PLUCK = [[[0, 0], [3, 2], [6, 3], [8, 1], [11, 2], [14, 3]], [[0, 0], [2, 1], [5, 3], [8, 2], [10, 1], [13, 3]]] as const; // qué cuerda, en qué momento
const FIVE = [74, 76, 81, 83, 86]; // las campanitas: siempre de la escala, nunca chocan
function faroles(i: number): Note[] {
  const p = writer(i + 1200);
  const at = i % 8;
  const part = ['intro', 'tune', 'bridge', 'tune2', 'rest', 'tune3', 'bridge', 'tune2'][Math.floor(i / 8) % 8];
  const chords = (part === 'bridge' ? F.b : F.a)[at];
  const chordAt = (s: number): Chord => chords[chords.length === 2 && s >= 8 ? 1 : 0];
  const calm = part === 'intro' || part === 'rest';
  // La guitarra puntea sola, como un koto; en el puente descansa y entra el piano eléctrico
  if (part !== 'bridge') PLUCK[at % 2].forEach(([s, k], n) => p.add(s, 'guitar', chordAt(s)[k + 1] + (k === 3 && calm ? 12 : 0), n === 5 ? 3 : 5, n ? 0.44 : 0.62));
  else chords.forEach((c, k) => p.strum(k * 8, 'keys', c.slice(1), chords.length === 2 ? 7 : 10, 0.52, 0.02));
  if (part !== 'intro') for (const s of at % 2 ? [6] : [4, 12]) p.strum(s, 'keys', chordAt(s).slice(2), 3, part === 'bridge' ? 0.26 : 0.34, 0.012);
  if (calm || part === 'bridge') chords.forEach((c, k) => p.strum(k * 8, 'pad', c.slice(1), 16 / chords.length, 0.46, 0));
  if (part !== 'intro' || at >= 4) {
    const [one, two] = [chords[0][0], chords[chords.length - 1][0]];
    p.add(0, 'bass', one, 6, 0.8);
    p.add(at % 2 ? 7 : 10, 'bass', at % 2 ? two : one + (one > 38 ? -5 : 7), at % 2 ? 7 : 5, 0.55);
  }
  if (part === 'tune') p.line('flute', F.tune[at], 0.56);
  if (part === 'tune2') { // pregunta la flauta y contesta la kalimba, una octava más arriba de a ratos
    p.line(at % 4 < 2 ? 'flute' : 'kalimba', F.tune[at], at % 4 < 2 ? 0.54 : 0.7);
    if (at % 4 === 3) p.line('marimba', F.tune[at], 0.4, -12);
  }
  if (part === 'tune3') {
    p.line('felt', F.tune[at], 0.62);
    p.line('kalimba', F.tune[at].filter(([s]) => s >= 6), 0.3);
  }
  if (part === 'bridge') p.line(i < 32 ? 'felt' : 'flute', F.bridge[at], i < 32 ? 0.62 : 0.52);
  // Campanitas sueltas, como los faroles que se van encendiendo
  if (calm || at % 4 === 3) [2, 7, 11].forEach((s, k) => (i * 5 + k * 3) % 4 < (calm ? 3 : 1) && p.add(s, 'kalimba', FIVE[(i * 3 + k * 2) % 5], 4, 0.26));
  if (!calm) {
    p.hits('kick', at % 2 ? [0, 11] : [0, 6, 10], 0.68);
    p.hits('rim', at === 7 ? [4, 12, 14] : [4, 12], 0.5, 0.012);
    if (part !== 'bridge') p.hits('snare', [12], 0.24, 0.016);
    p.hits('shaker', [0, 2, 4, 6, 8, 10, 12, 14], 0.3);
    p.hits('hat', at % 2 ? [6, 14] : [14], 0.24);
  } else if (at >= 4) p.hits('shaker', [2, 6, 10, 14], 0.24);
  return p.out;
}

// ---- Aurora: si bemol mayor. Noche de nieve junto al fuego: cajita de música, piano con sordina y cascabeles muy bajitos ----
const A = {
  a: [
    [[39, 55, 58, 62, 65]], [[38, 57, 60, 62, 65]], [[36, 55, 58, 62, 67]], [[41, 55, 58, 63, 65], [41, 57, 60, 63, 65]],
    [[39, 55, 58, 62, 65]], [[38, 54, 60, 63, 69]], [[43, 53, 58, 62, 65]], [[36, 55, 58, 62, 67], [41, 57, 60, 63, 67]],
  ] as Chord[][],
  b: [
    [[36, 55, 58, 62, 67]], [[41, 57, 60, 63, 67]], [[34, 55, 60, 62, 65]], [[43, 53, 58, 62, 65]],
    [[39, 55, 58, 62, 67]], [[40, 55, 58, 61, 67]], [[41, 53, 58, 62, 67]], [[41, 55, 58, 63, 65], [41, 57, 60, 63, 65]],
  ] as Chord[][],
  tune: [ // baja de a poco, como la nieve
    [[0, 77, 3], [3, 74, 3], [6, 70, 4], [10, 72, 2], [12, 74, 4]], [[0, 72, 3], [3, 69, 3], [6, 65, 9]],
    [[0, 75, 3], [3, 74, 3], [6, 70, 4], [10, 72, 2], [12, 74, 4]], [[0, 72, 6], [8, 70, 2], [10, 72, 6]],
    [[0, 77, 3], [3, 74, 3], [6, 70, 4], [10, 74, 2], [12, 77, 4]], [[0, 81, 5], [6, 78, 2], [8, 75, 4], [12, 74, 3]],
    [[0, 74, 3], [3, 77, 3], [6, 82, 6], [12, 81, 2], [14, 79, 2]], [[0, 79, 3], [3, 74, 3], [6, 72, 2], [8, 69, 4], [12, 72, 4]],
  ] as Line[],
  bridge: [
    [[0, 79, 6], [6, 77, 2], [8, 74, 7]], [[0, 77, 4], [4, 75, 4], [8, 72, 7]], [[0, 74, 6], [6, 72, 2], [8, 69, 4], [12, 70, 4]], [[0, 74, 11]],
    [[0, 74, 4], [4, 77, 4], [8, 79, 5], [14, 82, 2]], [[0, 82, 6], [6, 79, 2], [8, 76, 7]], [[0, 77, 6], [6, 74, 2], [8, 70, 7]], [[0, 70, 4], [4, 72, 4], [8, 75, 4], [12, 69, 4]],
  ] as Line[],
};
const FLAKES = [[[0, 0], [4, 2], [6, 3], [10, 1], [12, 2]], [[2, 1], [4, 3], [8, 2], [11, 3], [14, 1]]] as const; // qué nota del acorde, en qué momento
function aurora(i: number): Note[] {
  const p = writer(i + 1600);
  const at = i % 8;
  const part = ['intro', 'tune', 'bridge', 'tune2', 'rest', 'tune3', 'bridge', 'tune2'][Math.floor(i / 8) % 8];
  const chords = (part === 'bridge' ? A.b : A.a)[at];
  const chordAt = (s: number): Chord => chords[chords.length === 2 && s >= 8 ? 1 : 0];
  const calm = part === 'intro' || part === 'rest';
  // Copos: el acorde deshecho en la cajita; con la melodía encima se corre al piano, más bajito
  FLAKES[at % 2].forEach(([s, k]) => p.add(s, calm ? 'bell' : 'keys', chordAt(s)[k + 1] + (calm ? 12 : 0), calm ? 5 : 4, (s % 8 ? 0.3 : 0.42) * (calm ? 1.1 : 1)));
  chords.forEach((c, k) => p.strum(k * 8, 'pad', c.slice(1), 16 / chords.length, calm ? 0.52 : 0.36, 0));
  if (!calm) chords.forEach((c, k) => p.strum(k * 8, 'keys', c.slice(1), chords.length === 2 ? 7 : 11, 0.44, 0.022));
  if (part !== 'intro' || at >= 4) {
    const [one, two] = [chords[0][0], chords[chords.length - 1][0]];
    p.add(0, 'bass', one, 7, 0.78);
    p.add(at % 2 ? 10 : 8, 'bass', at % 2 || chords.length === 2 ? two : one > 40 ? one - 5 : one + 7, 5, 0.5);
  }
  if (part === 'tune') p.line('bell', A.tune[at], 0.66);
  if (part === 'tune2') { // la canta la flauta y la cajita la sigue desde arriba, solo en los finales
    p.line('flute', A.tune[at], 0.5);
    p.line('bell', A.tune[at].filter(([s]) => s >= 8), 0.3, 12);
  }
  if (part === 'tune3') {
    p.line('felt', A.tune[at], 0.64);
    if (at % 2) p.line('kalimba', A.tune[at].filter(([s]) => s >= 6), 0.34);
  }
  if (part === 'bridge') p.line(i < 32 ? 'felt' : 'flute', A.bridge[at], i < 32 ? 0.64 : 0.5);
  if (!calm) {
    p.hits('kick', at % 2 ? [0, 7] : [0, 10], 0.6);
    p.hits('rim', at === 7 ? [4, 12, 15] : [4, 12], 0.4, 0.014);
    if (part !== 'bridge') p.hits('snare', [12], 0.2, 0.018);
    p.hits('sleigh', part === 'bridge' ? [4, 12] : [0, 4, 8, 12], 0.3);
    p.hits('shaker', [2, 6, 10, 14], 0.22);
  } else if (at >= 4) p.hits('sleigh', [4, 12], 0.22);
  return p.out;
}

// ---- Nubes: re mayor con la cuarta subida, que la deja flotando. Arpa, flauta que sube de a saltos y una campana de oro muy lejos ----
const N = {
  a: [
    [[43, 59, 62, 66, 69]], [[43, 57, 61, 64, 69]], [[42, 57, 61, 64, 66]], [[35, 57, 61, 62, 66]],
    [[40, 55, 59, 62, 66]], [[45, 55, 59, 62, 64], [45, 55, 61, 64, 66]], [[38, 57, 61, 64, 66]], [[42, 57, 60, 62, 66]],
  ] as Chord[][],
  b: [
    [[35, 57, 62, 66, 69]], [[40, 56, 59, 62, 66]], [[43, 59, 62, 66, 69]], [[42, 57, 62, 66, 69]],
    [[40, 55, 59, 62, 66]], [[42, 57, 59, 61, 64], [42, 58, 61, 64, 66]], [[35, 57, 61, 62, 66], [40, 56, 59, 62, 66]], [[45, 55, 59, 62, 64], [45, 55, 61, 64, 66]],
  ] as Chord[][],
  tune: [ // sube de isla en isla y baja planeando
    [[0, 69, 3], [3, 74, 3], [6, 78, 6], [12, 76, 2], [14, 74, 2]], [[0, 76, 4], [4, 73, 2], [6, 69, 9]],
    [[0, 69, 3], [3, 73, 3], [6, 76, 6], [12, 74, 2], [14, 73, 2]], [[0, 74, 6], [8, 73, 2], [10, 74, 2], [12, 78, 4]],
    [[0, 79, 3], [3, 78, 3], [6, 74, 4], [10, 71, 2], [12, 74, 4]], [[0, 76, 6], [6, 74, 2], [8, 73, 4], [12, 69, 3]],
    [[0, 78, 3], [3, 76, 3], [6, 74, 2], [8, 69, 7]], [[0, 66, 3], [3, 69, 3], [6, 74, 4], [10, 72, 2], [12, 74, 3]],
  ] as Line[],
  bridge: [
    [[0, 78, 6], [6, 76, 2], [8, 74, 7]], [[0, 76, 4], [4, 74, 4], [8, 71, 4], [12, 68, 3]], [[0, 69, 4], [4, 71, 4], [8, 74, 7]], [[0, 74, 3], [3, 76, 3], [6, 78, 9]],
    [[0, 79, 6], [6, 78, 2], [8, 76, 4], [12, 74, 4]], [[0, 73, 6], [6, 71, 2], [8, 70, 6], [14, 73, 2]], [[0, 74, 4], [4, 78, 4], [8, 76, 4], [12, 80, 4]], [[0, 81, 6], [6, 79, 2], [8, 76, 4], [12, 73, 4]],
  ] as Line[],
};
const HARP = [[0, 0], [2, 1], [4, 2], [6, 3], [8, 4], [10, 3], [12, 2], [14, 1]] as const; // la mano que sube y vuelve; el 4 es el agudo de arriba
const RE = [2, 4, 6, 7, 9, 11, 13]; // la escala, para la segunda flauta: siempre dos notas más abajo
const below = (m: number): number => {
  const [o, k] = [Math.floor((m - 2) / 12) * 12, RE.indexOf(((m - 2) % 12) + 2)];
  return k < 0 ? m - 3 : k < 2 ? o - 12 + RE[k + 5] : o + RE[k - 2];
};
function nubes(i: number): Note[] {
  const p = writer(i + 2000);
  const at = i % 8;
  const part = ['intro', 'tune', 'bridge', 'tune2', 'rest', 'tune3', 'bridge', 'tune2'][Math.floor(i / 8) % 8];
  const chords = (part === 'bridge' ? N.b : N.a)[at];
  const chordAt = (s: number): Chord => chords[chords.length === 2 && s >= 8 ? 1 : 0];
  const calm = part === 'intro' || part === 'rest';
  // El arpa no para nunca; con la melodía encima deja huecos para que respire
  for (const [s, k] of HARP) {
    if (!calm && (s === 6 || s === 14)) continue;
    const c = chordAt(s);
    p.add(s, 'guitar', k === 4 ? c[2] + 12 : c[k + 1], 5, (s % 8 ? 0.36 : 0.52) * (calm ? 1.1 : 0.9));
  }
  chords.forEach((c, k) => p.strum(k * 8, 'pad', c.slice(1), 16 / chords.length, calm ? 0.54 : 0.4, 0));
  if (!calm) for (const s of chords.length === 2 ? [0, 8] : at % 2 ? [0] : [0, 11]) p.strum(s, 'keys', chordAt(s).slice(1), s ? 4 : 7, s === 11 ? 0.26 : 0.4, 0.02);
  if (part !== 'intro' || at >= 4) {
    const [one, two] = [chords[0][0], chords[chords.length - 1][0]];
    p.add(0, 'bass', one, 6, 0.78);
    p.add(at % 2 ? 6 : 10, 'bass', two === one ? (one > 40 ? one - 5 : one + 7) : one, 2, 0.42);
    p.add(at % 2 ? 8 : 12, 'bass', two, at % 2 ? 7 : 4, 0.52);
  }
  if (part === 'tune') p.line('flute', N.tune[at], 0.56);
  if (part === 'tune2') { // canta la kalimba y la flauta le contesta al final de cada frase
    p.line('kalimba', N.tune[at], 0.66);
    if (at % 4 === 3) p.line('flute', N.tune[at].filter(([s]) => s >= 8), 0.44);
  }
  if (part === 'tune3') { // las dos flautas juntas
    p.line('flute', N.tune[at], 0.52);
    p.line('flute', N.tune[at].map(([s, m, len]) => [s, below(m), len] as const), 0.3);
  }
  if (part === 'bridge') p.line(i < 32 ? 'felt' : 'flute', N.bridge[at], i < 32 ? 0.64 : 0.5);
  if (at === 0) p.add(0, 'bell', part === 'bridge' ? 66 : 62, 12, 0.34); // la campana, una vez por vuelta
  if (calm) [3, 7, 13].forEach((s, k) => (i * 3 + k * 2) % 4 < 2 && p.add(s, 'kalimba', chordAt(s)[2 + ((i + k) % 3)] + 12, 4, 0.24));
  if (!calm) {
    p.hits('kick', at % 2 ? [0, 8, 11] : [0, 10], 0.62);
    p.hits('rim', at === 7 ? [4, 12, 14] : [4, 12], 0.42, 0.013);
    if (part !== 'bridge') p.hits('snare', [12], 0.2, 0.017);
    p.hits('shaker', [0, 2, 4, 6, 8, 10, 12, 14], 0.24);
    p.hits('hat', at % 2 ? [6, 14] : [14], 0.2);
  } else if (at >= 4) p.hits('shaker', [2, 6, 10, 14], 0.2);
  return p.out;
}

// Lo que toca una pieza, para no grabar instrumentos de más.
export const instrumentsOf = (id: PieceId): Set<Inst> => new Set(Array.from({ length: PIECES[id].bars }, (_, i) => PIECES[id].bar(i)).flat().map((n) => n.inst));

export const PIECES: Record<PieceId, Piece> = {
  hamaca: { bpm: 78, swing: 0.3, bars: 64, bar: hamaca },
  orilla: { bpm: 92, swing: 0.1, bars: 40, bar: orilla },
  marea: { bpm: 72, swing: 0.12, bars: 32, bar: marea },
  faroles: { bpm: 82, swing: 0.26, bars: 64, bar: faroles },
  aurora: { bpm: 74, swing: 0.22, bars: 64, bar: aurora },
  nubes: { bpm: 80, swing: 0.16, bars: 64, bar: nubes },
};
