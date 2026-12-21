// Sonidos sintetizados una sola vez: lazos sin costura y golpes sueltos. Sin archivos.

export const ENGINE_BASE_HZ = 100; // explosiones por segundo de los lazos de motor a velocidad 1

const TAU = Math.PI * 2;
type Rng = () => number; // -1..1

export function rng(seed: number): Rng {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  };
}

// Filtro de estado variable: grave y banda a la vez; la frecuencia puede cambiar en cada muestra.
export function filter(sr: number) {
  let a = 0;
  let b = 0;
  let lastHz = 0;
  let g = 0;
  const out = { low: 0, band: 0 };
  return (x: number, hz: number, q: number): typeof out => {
    if (hz !== lastHz) g = Math.tan((Math.PI * Math.min(hz, sr * 0.45)) / sr);
    lastHz = hz;
    const k = 1 / q;
    const h = (x - (g + k) * a - b) / (1 + g * (g + k));
    const bp = g * h + a;
    const lp = g * bp + b;
    a = g * h + bp;
    b = g * bp + lp;
    out.low = lp;
    out.band = bp * k;
    return out;
  };
}

const LOOP_RMS = 0.25;
// Lazos: sin componente continua y todos con el mismo RMS.
export function loopLevel(d: Float32Array): Float32Array {
  let mean = 0;
  for (let i = 0; i < d.length; i++) mean += d[i] / d.length;
  let sq = 0;
  for (let i = 0; i < d.length; i++) sq += (d[i] - mean) ** 2;
  const g = LOOP_RMS / Math.max(1e-9, Math.sqrt(sq / d.length));
  for (let i = 0; i < d.length; i++) d[i] = (d[i] - mean) * g;
  return d;
}

// Lazo de `n` muestras a partir de un generador con memoria: la cola se funde con el principio.
export function seamless(n: number, xf: number, gen: () => number): Float32Array {
  const raw = new Float32Array(n + xf);
  for (let i = 0; i < raw.length; i++) raw[i] = gen();
  const d = raw.slice(0, n);
  for (let i = 0; i < xf; i++) {
    const u = i / xf;
    d[i] = raw[i] * Math.sqrt(u) + raw[n + i] * Math.sqrt(1 - u);
  }
  return d;
}

// Sonido suelto de pico conocido, con entrada y salida sin clic.
export function shot(sr: number, seconds: number, gen: (t: number) => number): Float32Array {
  const n = Math.round(seconds * sr);
  const d = new Float32Array(n);
  const fade = 0.012 * sr;
  let peak = 1e-9;
  for (let i = 0; i < n; i++) {
    d[i] = gen(i / sr) * Math.min(1, i / (0.0008 * sr)) * Math.min(1, (n - 1 - i) / fade);
    peak = Math.max(peak, Math.abs(d[i]));
  }
  for (let i = 0; i < n; i++) d[i] *= 0.9 / peak;
  return d;
}

// Motor: una explosión por ciclo, cada una un poco distinta, con las resonancias del escape.
function engineLoop(sr: number, cycles: number, seed: number, res: [hz: number, amp: number, decay: number][], hiss: number): Float32Array {
  const r = rng(seed);
  const period = sr / ENGINE_BASE_HZ;
  const n = Math.round(period * cycles);
  const d = new Float32Array(n);
  const len = Math.round(0.035 * sr);
  const attack = 0.0006 * sr;
  const nd = Math.exp(-1 / (0.0025 * sr));
  for (let c = 0; c < cycles; c++) {
    const at = Math.round((c + r() * 0.02) * period);
    const amp = (c % 2 ? 0.8 : 1) * (1 + r() * 0.1);
    const parts = res.map(([hz, a, decay]) => ({ w: (TAU * hz * (1 + r() * 0.015)) / sr, e: a, d: Math.exp(-1 / (decay * sr)) }));
    let noise = 0;
    let ne = hiss;
    for (let i = 0; i < len; i++) {
      let x = 0;
      for (const p of parts) {
        x += Math.sin(i * p.w) * p.e;
        p.e *= p.d;
      }
      noise += (r() - noise) * 0.45;
      x += noise * ne;
      ne *= nd;
      d[(at + i + n) % n] += x * amp * Math.min(1, i / attack);
    }
  }
  // Saturado: menos pico para el mismo volumen, y el escape gana aspereza.
  loopLevel(d);
  for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * 4);
  return loopLevel(d);
}

// Goma patinando: tono que tiembla, con armónicos y aire. La fase cierra justo en el lazo.
function squealLoop(sr: number): Float32Array {
  const r = rng(31);
  const n = Math.round(2.4 * sr);
  const wobble = [3, 7, 11, 19, 29, 43].map((k) => ({ k, p: r() * Math.PI, a: 0.012 + 0.006 * r() }));
  const phase = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    let j = 0;
    for (const w of wobble) j += Math.sin((TAU * w.k * i) / n + w.p) * w.a;
    phase[i] = acc;
    acc += (740 * (1 + j)) / sr;
  }
  const fix = Math.round(acc) / acc;
  const f = filter(sr);
  const air = seamless(n, Math.round(0.05 * sr), () => f(r(), 1500, 1.2).band);
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = phase[i] * fix * TAU;
    const am = 1 + 0.25 * Math.sin((TAU * 53 * i) / n) + 0.15 * Math.sin((TAU * 131 * i) / n + 1);
    d[i] = (Math.sin(p) + 0.5 * Math.sin(2 * p + 0.6) + 0.28 * Math.sin(3 * p + 1.1) + 0.1 * Math.sin(5 * p)) * am + air[i] * 2.2;
  }
  return loopLevel(d);
}

// Piedritas: granos sueltos sobre un fondo grave.
function gravelLoop(sr: number): Float32Array {
  const r = rng(47);
  const low = filter(sr);
  const grain = filter(sr);
  const decay = Math.exp(-1 / (0.006 * sr));
  let e = 0;
  let hz = 900;
  return loopLevel(
    seamless(Math.round(1.7 * sr), Math.round(0.05 * sr), () => {
      if (r() > 1 - 260 / sr) {
        e = 0.4 + 0.6 * Math.abs(r());
        hz = 700 + 900 * Math.abs(r());
      }
      e *= decay;
      return low(r(), 170, 0.8).low * 2.2 + grain(r() * e, hz, 1.4).band * 1.6;
    }),
  );
}

// Metal contra piedra: ruido áspero cortado en dientes irregulares.
function scraper(sr: number, seed: number): () => number {
  const r = rng(seed);
  const a = filter(sr);
  const b = filter(sr);
  let tooth = 0;
  let rate = 90;
  return () => {
    tooth += rate / sr;
    if (tooth >= 1) {
      tooth -= 1;
      rate = 95 + r() * 40;
    }
    const x = r() * (0.25 + (1 - tooth) ** 2);
    return a(x, 2300, 2.5).band + 0.8 * b(x, 950, 2).band;
  };
}

// Notas cortas de campanita de juguete, en escalera.
function chime(sr: number, notes: number[]): Float32Array {
  const step = 0.07;
  return shot(sr, step * (notes.length - 1) + 0.28, (t) => {
    let x = 0;
    for (let i = 0; i < notes.length; i++) {
      const u = t - i * step;
      if (u < 0) break;
      const w = TAU * notes[i] * u;
      x += (Math.sin(w) + 0.35 * Math.sin(w * 2) + 0.22 * Math.sin(w * 3.01)) * Math.min(1, u / 0.003) * Math.exp(-u / 0.06);
    }
    return x;
  });
}

// Soplido: ruido que barre hacia arriba y vuelve, con un «pum» grave al salir.
function whoosh(sr: number, seconds: number, top: number, boom: number, seed: number): Float32Array {
  const r = rng(seed);
  const f = filter(sr);
  let p = 0;
  return shot(sr, seconds, (t) => {
    const u = t / seconds;
    const env = Math.min(1, t / 0.02) * (1 - u) ** 1.6;
    const hz = 350 + (top - 350) * Math.sin(Math.PI * Math.min(1, u * 1.15) ** 0.55);
    p += (55 + 110 * Math.exp(-t / 0.05)) / sr;
    return f(r(), hz, 1.1).band * env * 1.7 + Math.sin(TAU * p) * Math.exp(-t / (0.09 * boom)) * 0.55 * boom;
  });
}

// Golpe seco: bombo grave, chasquido y unas chapas que suenan apenas.
function thud(sr: number, seconds: number, from: number, to: number, body: number, crack: number, plates: number[], seed: number): Float32Array {
  const r = rng(seed);
  const f = filter(sr);
  let p = 0;
  return shot(sr, seconds, (t) => {
    p += (to + (from - to) * Math.exp(-t / 0.03)) / sr;
    let x = Math.tanh(1.8 * Math.sin(TAU * p)) * Math.exp(-t / body);
    x += f(r(), 2600, 0.7).low * crack * (Math.exp(-t / 0.014) + 0.25 * Math.exp(-t / 0.07));
    for (let i = 0; i < plates.length; i++) x += Math.sin(TAU * plates[i] * t) * 0.24 * Math.exp(-t / (0.085 - i * 0.012));
    return Math.tanh(1.5 * x);
  });
}

// Trompo: chirrido que cae mientras pega dos vueltas.
function spin(sr: number): Float32Array {
  const r = rng(61);
  const f = filter(sr);
  const seconds = 1.2;
  let phase = 0;
  return shot(sr, seconds, (t) => {
    const u = t / seconds;
    const turn = Math.sin(TAU * 2 * u - 0.6);
    phase += (900 - 430 * u + 130 * turn) / sr;
    const p = TAU * phase;
    const env = Math.min(1, t / 0.02) * (1 - u) ** 0.7 * (0.65 + 0.35 * turn);
    return (Math.sin(p) + 0.45 * Math.sin(2 * p) + 0.25 * Math.sin(3 * p) + f(r(), 1400, 1).band * 1.8) * env;
  });
}

function noiseLoop(sr: number): Float32Array {
  const r = rng(5);
  let brown = 0;
  return loopLevel(
    seamless(Math.round(2.3 * sr), Math.round(0.05 * sr), () => {
      const w = r();
      brown += (w - brown) * 0.08;
      return brown * 3 + w * 0.35;
    }),
  );
}

function scrapeShot(sr: number): Float32Array {
  const next = scraper(sr, 72);
  return shot(sr, 0.26, (t) => next() * Math.min(1, t / 0.006) * Math.exp(-t / 0.08));
}

const RATE = 48000; // Hz; si el AudioContext va a otra frecuencia, él convierte
const recipes = {
  // Dos lazos de motor de distinto largo: el conjunto no se repite de forma audible.
  engineOn: () => engineLoop(RATE, 64, 11, [[150, 0.8, 0.007], [410, 0.9, 0.006], [880, 0.6, 0.004], [1750, 0.4, 0.0025], [3100, 0.15, 0.0015]], 1.3),
  engineOff: () => engineLoop(RATE, 90, 12, [[130, 1, 0.008], [290, 0.8, 0.007], [560, 0.3, 0.004]], 0.35),
  noise: () => noiseLoop(RATE),
  gravel: () => gravelLoop(RATE),
  squeal: () => squealLoop(RATE),
  scrape: () => loopLevel(seamless(Math.round(1.1 * RATE), Math.round(0.03 * RATE), scraper(RATE, 71))),
  level1: () => chime(RATE, [659]),
  level2: () => chime(RATE, [880, 1109]),
  level3: () => chime(RATE, [1175, 1480, 1976]),
  boost: () => whoosh(RATE, 0.65, 2400, 1, 81),
  nitro: () => whoosh(RATE, 1.1, 3400, 1.9, 82),
  scrapeShot: () => scrapeShot(RATE),
  hit: () => thud(RATE, 0.5, 190, 52, 0.11, 2.2, [388, 671, 1130, 1790], 91),
  land: () => thud(RATE, 0.42, 130, 48, 0.12, 1.6, [240, 505], 92),
  spin: () => spin(RATE),
};

export type SoundName = keyof typeof recipes;
export type SoundBank = Record<SoundName, AudioBuffer>;

const names = Object.keys(recipes) as SoundName[];
const ready: Partial<Record<SoundName, Float32Array>> = {};
const get = (name: SoundName): Float32Array => (ready[name] ??= recipes[name]());

// Sintetiza el próximo sonido que falte (unos ms cada uno); falso cuando ya están todos. No necesita AudioContext: así
// se preparan de a uno mientras se mira el lobby y el primer clic no se traba.
export function prepareNextSound(): boolean {
  const missing = names.find((n) => !ready[n]);
  if (missing) get(missing);
  return !!missing;
}

export function createSoundBank(ctx: BaseAudioContext): SoundBank {
  const out = {} as SoundBank;
  for (const name of names) {
    const d = get(name);
    out[name] = ctx.createBuffer(1, d.length, RATE);
    out[name].getChannelData(0).set(d);
  }
  return out;
}
