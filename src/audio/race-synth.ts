// Instrumentos y avisos de Carrera (S-02), sintetizados una sola vez como los de synth.ts.
import { filter, loopLevel, rng, seamless, shot } from './synth';

const RATE = 48000;
const LOOP_RATE = 32000; // lazos largos de órgano y coro: menos memoria y menos cuentas
const LOOP_S = 2; // s: todas las frecuencias cierran si son múltiplos de 0,5 Hz
const TAU = Math.PI * 2;
export const midiHz = (m: number): number => 440 * 2 ** ((m - 69) / 12);
const half = (hz: number): number => Math.round(hz * LOOP_S) / LOOP_S;

// Lo largo se calcula por partes (`yield`), para no trabar la página mientras se prepara.
type Parts = Generator<void, Float32Array>;

// Órgano: dos hileras de tubos apenas desafinadas entre sí (baten).
function* organ(midi: number): Parts {
  const f0 = half(midiHz(midi));
  const stops: [number, number][] = [[0.5, 0.35], [1, 1], [2, 0.6], [3, 0.4], [4, 0.32], [6, 0.16], [8, 0.12]];
  const d = new Float32Array(LOOP_S * LOOP_RATE);
  for (const [base, gain, phase] of [[f0, 1, 0], [f0 + 1, 0.55, 1.3]]) {
    for (const [h, a] of stops) {
      const w = (TAU * half(base * h)) / LOOP_RATE;
      for (let i = 0; i < d.length; i++) d[i] += Math.sin(w * i + phase * h) * a * gain;
      yield;
    }
  }
  return loopLevel(d);
}

// Coro: un ciclo con las formantes de una «a-o» oscura, leído por cuatro voces con vibrato propio.
function* choir(midi: number): Parts {
  const f0 = half(midiHz(midi));
  const size = 2048;
  const table = new Float32Array(size);
  const formant = (hz: number, at: number, width: number): number => Math.exp(-(((hz - at) / width) ** 2));
  for (let h = 1; h * f0 < 4200; h++) {
    const hz = h * f0;
    const a = (0.25 / h + formant(hz, 620, 110) * 0.9 + formant(hz, 1040, 130) * 0.55 + formant(hz, 2500, 220) * 0.16) / Math.sqrt(h);
    for (let i = 0; i < size; i++) table[i] += a * Math.sin((TAU * h * i) / size + h * h);
  }
  const d = new Float32Array(LOOP_S * LOOP_RATE);
  for (const [detune, vib, phase] of [[-1, 9, 0.1], [-0.5, 11, 0.37], [0.5, 10, 0.62], [1, 8, 0.84]]) {
    const f = f0 + detune;
    const rate = vib / LOOP_S;
    const depth = (0.008 * f) / (TAU * rate); // en ciclos
    for (let i = 0; i < d.length; i++) {
      const t = i / LOOP_RATE;
      const x = (f * t + depth * Math.sin(TAU * (rate * t + phase)) + phase) * size;
      const k = Math.floor(x);
      const a = table[k & (size - 1)];
      d[i] += a + (table[(k + 1) & (size - 1)] - a) * (x - k);
    }
    yield;
  }
  return loopLevel(d);
}

// Diente de sierra de armónicos limitados.
const saw = (p: number, n: number): number => {
  let x = 0;
  for (let h = 1; h <= n; h++) x += Math.sin(TAU * h * p) / h;
  return x;
};

function bass(): Float32Array {
  const f0 = midiHz(38);
  const f = filter(RATE);
  return shot(RATE, 0.5, (t) => Math.tanh(2 * f(saw(f0 * t, 14), 160 + 1100 * Math.exp(-t / 0.07), 1.4).low) * (0.35 + 0.65 * Math.exp(-t / 0.18)));
}

function brass(): Float32Array {
  const f0 = midiHz(50);
  const f = filter(RATE);
  return shot(RATE, 0.9, (t) => {
    const env = Math.min(1, t / 0.035) * (0.55 + 0.45 * Math.exp(-t / 0.2)) * Math.min(1, (0.9 - t) / 0.2);
    return Math.tanh(1.6 * f(saw(f0 * t, 12) + saw(f0 * 1.006 * t, 12), 400 + 2600 * Math.min(1, t / 0.06) * Math.exp(-t / 0.5), 0.9).low) * env;
  });
}

// Chapas y campanas: parciales sueltos, cada uno con su caída.
function metal(seconds: number, partials: [hz: number, amp: number, decay: number][], crack: number, seed: number, rate = RATE): Float32Array {
  const r = rng(seed);
  const f = filter(rate);
  return shot(rate, seconds, (t) => {
    let x = f(r(), 4200, 0.8).band * crack * Math.exp(-t / 0.012);
    for (const [hz, a, decay] of partials) x += Math.sin(TAU * hz * t) * a * Math.exp(-t / decay);
    return x;
  });
}
const bell = (hz: number, seconds: number, decay: number, seed: number, rate = RATE): Float32Array =>
  metal(seconds, [[hz * 0.5, 0.35, decay * 1.4], [hz, 1, decay], [hz * 1.19, 0.45, decay * 0.7], [hz * 1.5, 0.3, decay * 0.6], [hz * 2, 0.5, decay * 0.45], [hz * 2.74, 0.25, decay * 0.3], [hz * 3.76, 0.15, decay * 0.2]], 0.5, seed, rate);

// Ruido filtrado con envolvente: redoblante, platos, salpicadura.
function burst(seconds: number, type: 'low' | 'band', hz: (t: number) => number, q: number, env: (t: number) => number, seed: number, tone = 0): Float32Array {
  const r = rng(seed);
  const f = filter(RATE);
  return shot(RATE, seconds, (t) => f(r(), hz(t), q)[type] * env(t) + (tone ? Math.sin(TAU * tone * t) * Math.exp(-t / 0.05) * 0.6 : 0));
}
// Plato: ruido sin graves.
function cymbal(seconds: number, decay: number, seed: number): Float32Array {
  const r = rng(seed);
  const low = filter(RATE);
  return shot(RATE, seconds, (t) => {
    const x = r();
    return (x - low(x, 6000, 0.7).low) * Math.exp(-t / decay);
  });
}

function drum(seconds: number, from: number, to: number, decay: number, click: number, seed: number): Float32Array {
  const r = rng(seed);
  let p = 0;
  return shot(RATE, seconds, (t) => {
    p += (to + (from - to) * Math.exp(-t / 0.022)) / RATE;
    return Math.tanh(2.2 * Math.sin(TAU * p)) * Math.exp(-t / decay) + r() * click * Math.exp(-t / 0.003);
  });
}

// Sorteo: tics a 12 Hz, como la ruleta del HUD, subiendo por la escala.
function roll(): Float32Array {
  const notes = [74, 77, 81, 79, 76, 82].map(midiHz);
  return shot(RATE, 1, (t) => {
    const i = Math.floor(t * 12);
    const u = t - i / 12;
    return Math.sin(TAU * notes[i % notes.length] * u) * Math.min(1, u / 0.002) * Math.exp(-u / 0.022);
  });
}

// Notas cortas seguidas (resultado del sorteo).
function arpeggio(midis: number[], step: number): Float32Array {
  return shot(RATE, step * (midis.length - 1) + 0.45, (t) => {
    let x = 0;
    midis.forEach((m, i) => {
      const u = t - i * step;
      if (u >= 0) x += (Math.sin(TAU * midiHz(m) * u) + 0.4 * Math.sin(TAU * midiHz(m) * 2.01 * u)) * Math.min(1, u / 0.003) * Math.exp(-u / 0.14);
    });
    return x;
  });
}

// Tono que se desliza (tiro, gota de Aceite, reaparición).
function glide(seconds: number, from: number, to: number, wobble: number, seed: number): Float32Array {
  const r = rng(seed);
  const f = filter(RATE);
  let p = 0;
  return shot(RATE, seconds, (t) => {
    const u = t / seconds;
    p += (from * (to / from) ** u * (1 + wobble * Math.sin(TAU * 23 * t))) / RATE;
    return (Math.sin(TAU * p) + 0.35 * Math.sin(TAU * 2.7 * p) + 0.5 * f(r(), 1800, 1).band) * (1 - u) ** 1.3;
  });
}

// Fuego lejano: soplo grave y chasquidos sueltos.
function fire(): Float32Array {
  const r = rng(131);
  const low = filter(RATE);
  const snap = filter(RATE);
  let e = 0;
  let hz = 2000;
  return loopLevel(
    seamless(Math.round(3.3 * RATE), Math.round(0.08 * RATE), () => {
      if (r() > 1 - 26 / RATE) {
        e = 0.3 + 0.7 * r() ** 2;
        hz = 1800 + 1400 * Math.abs(r());
      }
      e *= 0.995;
      return low(r(), 220, 0.7).low * 1.4 + snap(r() * e, hz, 2).band * 2.5;
    }),
  );
}

const recipes = {
  // Instrumentos (alturas base: ver `base` más abajo).
  organLow: () => organ(50),
  organHigh: () => organ(74),
  choirLow: () => choir(50),
  choirMid: () => choir(60),
  choirHigh: () => choir(70),
  bass,
  brass,
  kick: () => drum(0.28, 165, 46, 0.075, 0.5, 101),
  snare: () => burst(0.22, 'band', () => 2100, 0.8, (t) => Math.exp(-t / 0.05), 102, 185),
  anvil: () => metal(0.42, [[523, 0.5, 0.09], [1109, 1, 0.07], [1661, 0.7, 0.055], [2417, 0.6, 0.04], [3389, 0.4, 0.03]], 2, 103),
  hat: () => cymbal(0.09, 0.02, 104),
  tom: () => drum(0.3, 210, 92, 0.09, 0.25, 105),
  crash: () => cymbal(1.6, 0.42, 106),
  // Avisos.
  light: () => metal(0.55, [[147, 1, 0.16], [440, 0.7, 0.14], [880, 0.35, 0.09], [1175, 0.2, 0.05]], 1.2, 111),
  go: () => metal(1.3, [[147, 1, 0.45], [294, 0.7, 0.4], [587, 0.8, 0.5], [880, 0.6, 0.55], [1175, 0.5, 0.45], [1760, 0.25, 0.3]], 2.2, 112),
  box: () => burst(0.35, 'band', (t) => 900 + 5000 * Math.exp(-t / 0.05), 1.2, (t) => Math.exp(-t / 0.06) + 0.5 * Math.exp(-t / 0.15) * (Math.sin(t * 190) > 0.6 ? 1 : 0), 113, 196),
  roll,
  got: () => arpeggio([74, 81, 86], 0.07),
  throw: () => glide(0.35, 220, 880, 0.05, 114),
  drop: () => glide(0.3, 420, 90, 0.18, 115),
  bounce: () => metal(0.3, [[740, 1, 0.06], [1245, 0.7, 0.045], [2093, 0.4, 0.03]], 1, 116),
  nutHit: () => metal(0.7, [[98, 1.2, 0.09], [392, 0.8, 0.16], [622, 0.9, 0.2], [1047, 0.6, 0.14], [1865, 0.4, 0.08]], 2.5, 117),
  oilHit: () => burst(0.6, 'low', (t) => 300 + 2500 * Math.exp(-t / 0.12), 2, (t) => Math.min(1, t / 0.015) * Math.exp(-t / 0.16) * (1 + 0.6 * Math.sin(t * 110)), 118, 80),
  lap: () => bell(midiHz(81), 1.1, 0.3, 121),
  lastLap: () => bell(midiHz(62), 2.2, 0.7, 122),
  respawn: () => glide(0.7, 1200, 300, 0.02, 123),
  trick: () => arpeggio([69, 76, 81, 88], 0.05),
  toll: () => bell(midiHz(57), 1.8, 0.55, 125),
  horn: () => shot(RATE, 0.62, (t) => (t < 0.2 || t > 0.29 ? 1 : 0) * Math.tanh(1.6 * (Math.sin(TAU * 415 * t) + Math.sin(TAU * 523 * t) + 0.4 * Math.sin(TAU * 830 * t))) * Math.min(1, (0.62 - t) / 0.05)),
  truckHit: () => metal(0.6, [[74, 1.4, 0.12], [185, 1, 0.1], [410, 0.6, 0.08], [905, 0.4, 0.05]], 3, 126),
  // Bahía Coral (M-00): tambor de acero para la música, chirrido del ancla, pinzas del cangrejo y gaviota lejana.
  steel: () => metal(1.1, [[midiHz(74), 1, 0.3], [midiHz(74) * 2, 0.62, 0.2], [midiHz(74) * 3.01, 0.22, 0.11], [midiHz(74) * 4.1, 0.12, 0.06]], 0.25, 127),
  creak: () => glide(0.8, 210, 128, 0.16, 128),
  claws: () => shot(RATE, 0.55, (t) => {
    const u = t % 0.11;
    return (Math.sin(TAU * 1650 * u) + 0.8 * Math.sin(TAU * 2480 * u) + 0.5 * Math.sin(TAU * 610 * u)) * Math.exp(-u / 0.011) * (Math.floor(t / 0.11) % 3 === 2 ? 0.4 : 1);
  }),
  gull: () => {
    let p = 0;
    return shot(RATE, 1.5, (t) => {
      const u = (t % 0.5) / 0.38; // tres graznidos que caen
      if (u >= 1) return 0;
      p += (1750 - 700 * u + 260 * Math.sin(u * 3.1)) / RATE;
      return (Math.sin(TAU * p) + 0.5 * Math.sin(TAU * 2 * p) + 0.25 * Math.sin(TAU * 3 * p)) * Math.sin(Math.PI * Math.min(1, u)) ** 0.7 * (1 - t * 0.45);
    });
  },
  farBell: () => bell(midiHz(50), 4.5, 1.3, 124, LOOP_RATE),
  fire,
};

export type RaceSoundName = keyof typeof recipes;
export type RaceSoundBank = Record<RaceSoundName, AudioBuffer>;

// Altura MIDI con la que se grabó cada instrumento afinado.
export const base = { organLow: 50, organHigh: 74, choirLow: 50, choirMid: 60, choirHigh: 70, bass: 38, brass: 50 };

const rateOf = (name: RaceSoundName): number => (name.startsWith('organ') || name.startsWith('choir') || name === 'farBell' ? LOOP_RATE : RATE);
const names = Object.keys(recipes) as RaceSoundName[];
const ready: Partial<Record<RaceSoundName, Float32Array>> = {};
let pending: { name: RaceSoundName; parts: Parts } | null = null;

// Avanza un paso de ese sonido; devuelve los datos cuando queda terminado.
function step(name: RaceSoundName): Float32Array | undefined {
  if (pending?.name !== name) {
    const made = recipes[name]();
    if (made instanceof Float32Array) return (ready[name] = made);
    pending = { name, parts: made };
  }
  const next = pending.parts.next();
  if (!next.done) return undefined;
  pending = null;
  return (ready[name] = next.value);
}
const get = (name: RaceSoundName): Float32Array => {
  let d = ready[name];
  while (!d) d = step(name);
  return d;
};

export function prepareNextRaceSound(): boolean {
  const missing = names.find((n) => !ready[n]);
  if (missing) step(missing);
  return !!missing;
}

export function createRaceSoundBank(ctx: BaseAudioContext): RaceSoundBank {
  const out = {} as RaceSoundBank;
  for (const name of names) {
    const d = get(name);
    out[name] = ctx.createBuffer(1, d.length, rateOf(name));
    out[name].getChannelData(0).set(d);
  }
  return out;
}
