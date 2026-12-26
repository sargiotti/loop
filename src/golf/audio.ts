// Sonidos y música del golf, hechos por código. Respeta los volúmenes y el silencio de Loop.
import { filter, loopLevel, rng, seamless, shot } from '../audio/synth';
import { touchEnabled } from '../input/touch';
import { readPref, writePref } from '../prefs';
import { quality } from '../render/quality';
import { createGolfMusic, recordings } from './music';
import type { GolfMusic, Mood, Sounds } from './music';
import type { PieceId } from './music-score';

const TAU = Math.PI * 2;
const SR = 44100;
export type GolfSound = 'tick' | 'swing' | 'wood' | 'iron' | 'putt' | 'duff' | 'blast' | 'turf' | 'chime' | 'fly' | 'thud' | 'puff' | 'splash' | 'leaves' | 'pole' | 'cup' | 'pop' | 'good' | 'club' | 'ring' | 'cloud' | 'bell';

export interface Strike { kind: 'wood' | 'iron' | 'putt'; quality: 'perfect' | 'good' | 'bad'; power: number; sand: boolean; deep: boolean }

// Un golpe tiene tres capas: el chasquido del contacto, el cuerpo del palo que vibra (`modes`) y un empujón grave que baja de tono.
interface Hit { seed: number; seconds: number; crack: [hz: number, amp: number, decay: number]; modes: [hz: number, amp: number, decay: number][]; push: [from: number, to: number, amp: number, decay: number]; drive: number; echo: number }
function hitSound(sr: number, o: Hit): Float32Array {
  const r = rng(o.seed);
  const f = filter(sr);
  const [hz, amp, decay] = o.crack;
  const [from, to, weight, fall] = o.push;
  let phase = 0;
  const raw = shot(sr, o.seconds, (t) => {
    phase += (TAU * (to + (from - to) * Math.exp(-t * 55))) / sr;
    let v = f(r(), hz, 0.9).band * amp * Math.exp(-t / decay) * 3;
    v += Math.sin(phase) * weight * Math.exp(-t / fall);
    for (const [m, a, d] of o.modes) v += Math.sin(TAU * m * t) * a * Math.exp(-t / d);
    return Math.tanh(v * o.drive); // más lleno sin subir el pico
  });
  // Aire: dos rebotes cortos y apagados, como al borde de unos árboles.
  let low = 0;
  const wet = raw.map((v) => (low += (v - low) * 0.2));
  return raw.map((v, i) => v * 0.92 + o.echo * ((wet[i - Math.round(sr * 0.047)] ?? 0) * 0.5 + (wet[i - Math.round(sr * 0.113)] ?? 0) * 0.3));
}

// El estallido que va debajo del golpe: aire que revienta brillante y se cierra enseguida, con un grave que cae.
// Va apretado contra el tope: pesa por lo que dura arriba, no por el pico. La cola son rebotes cada vez más sordos, a cielo abierto.
function blastSound(sr: number): Float32Array {
  const r = rng(31);
  const f = filter(sr);
  const mid = filter(sr);
  let phase = 0;
  const raw = shot(sr, 0.95, (t) => {
    phase += (TAU * (46 + 150 * Math.exp(-t * 26))) / sr;
    const air = f(r(), 420 + 9500 * Math.exp(-t * 26), 0.75).low * (4.2 * Math.exp(-t / 0.03) + 0.9 * Math.exp(-t / 0.15));
    const crunch = mid(r(), 950, 0.6).band * 3.4 * Math.exp(-t / 0.05);
    const boom = (Math.sin(phase) + 0.45 * Math.sin(phase * 2 + 0.4) + 0.2 * Math.sin(phase * 3)) * Math.exp(-t / 0.13); // los armónicos son lo que se oye en un celular
    return Math.tanh((air + crunch + boom * 0.66) * 2.2);
  });
  const out = raw.slice();
  let low = 0;
  for (const [at, gain, dull] of [[0.041, 0.3, 0.3], [0.073, 0.24, 0.2], [0.127, 0.2, 0.13], [0.211, 0.15, 0.09], [0.331, 0.1, 0.06]]) {
    low = 0;
    for (let i = Math.round(at * sr), k = 0; i < out.length; i++, k++) out[i] += (low += (raw[k] - low) * dull) * gain * Math.min(1, (out.length - i) / (0.1 * sr));
  }
  return out;
}

function bank(sr: number): Record<GolfSound, () => Float32Array> {
  const bell = (t: number, hz: number, decay: number): number => (Math.sin(TAU * hz * t) + 0.35 * Math.sin(TAU * hz * 2.76 * t) * Math.exp(-t * 9)) * Math.exp(-t / decay);
  const noisy = (seed: number, seconds: number, hz: (t: number) => number, q: number, env: (t: number) => number, band = true) => (): Float32Array => {
    const r = rng(seed);
    const f = filter(sr);
    return shot(sr, seconds, (t) => {
      const o = f(r(), hz(t), q);
      return (band ? o.band : o.low) * env(t);
    });
  };
  const wood = (t: number, hz: number): number => Math.sin(TAU * hz * t * (1 - t * 1.5)) * Math.exp(-t * 48) + 0.5 * Math.sin(TAU * hz * 2.4 * t) * Math.exp(-t * 90);
  return {
    tick: () => shot(sr, 0.07, (t) => Math.sin(TAU * 1250 * t) * Math.exp(-t * 90)),
    club: () => shot(sr, 0.06, (t) => Math.sin(TAU * 620 * t) * Math.exp(-t * 80)),
    swing: noisy(3, 0.3, (t) => 500 + 2600 * Math.sin(Math.min(1, t / 0.22) * Math.PI * 0.5), 1.6, (t) => Math.sin(Math.min(1, t / 0.28) * Math.PI) ** 2),
    // Madera: chapa hueca que estalla, "¡TAK!". Hierro: más seco y brillante. Putter: suave, de madera. Debajo de los dos primeros va `blast`.
    wood: () => hitSound(sr, { seed: 5, seconds: 0.55, crack: [3300, 4.2, 0.011], modes: [[1120, 0.6, 0.036], [2690, 0.44, 0.03], [4310, 0.3, 0.022]], push: [330, 92, 0.8, 0.06], drive: 2.2, echo: 0.6 }),
    iron: () => hitSound(sr, { seed: 6, seconds: 0.45, crack: [4600, 4, 0.008], modes: [[1460, 0.5, 0.028], [3080, 0.42, 0.024], [5150, 0.24, 0.016]], push: [360, 120, 0.7, 0.045], drive: 2.2, echo: 0.5 }),
    putt: () => hitSound(sr, { seed: 7, seconds: 0.3, crack: [2600, 0.22, 0.002], modes: [[690, 0.7, 0.03], [1385, 0.26, 0.017], [2900, 0.07, 0.007]], push: [210, 135, 0.6, 0.04], drive: 1.05, echo: 0.16 }),
    duff: () => hitSound(sr, { seed: 8, seconds: 0.35, crack: [900, 0.6, 0.014], modes: [[390, 0.5, 0.02], [640, 0.25, 0.014]], push: [150, 80, 0.7, 0.05], drive: 1.1, echo: 0.2 }),
    blast: () => blastSound(sr),
    turf: noisy(14, 0.24, (t) => 1500 - 2800 * t, 0.7, (t) => Math.min(1, t * 160) * Math.exp(-t * 21)), // el pasto que se corta
    // El aro: cinco campanitas que suben con un soplo de aire abajo
    ring: () => shot(sr, 1.9, (t) => [784, 987.8, 1174.7, 1568, 1975.5].reduce((v, hz, i) => (t > i * 0.055 ? v + (0.85 - i * 0.1) * Math.min(1, (t - i * 0.055) * 140) * bell(t - i * 0.055, hz, 0.55) : v), 0) + 0.16 * (Math.random() * 2 - 1) * Math.min(1, t * 9) * Math.exp(-t * 5)),
    // Subirse al río de nube: un soplo que se abre y se va, con dos notas que suben
    cloud: () => {
      const [r, f] = [rng(16), filter(sr)];
      return shot(sr, 1.5, (t) => f(r(), 500 + 1500 * Math.sin(Math.min(1, t / 0.9) * Math.PI * 0.5), 1.1).band * Math.min(1, t * 9) * Math.exp(-t * 2.6) * 1.1 + [587.3, 880].reduce((v, hz, i) => (t > i * 0.12 ? v + 0.3 * Math.min(1, (t - i * 0.12) * 60) * bell(t - i * 0.12, hz, 0.5) : v), 0));
    },
    // La campana de oro: grande y redonda, tarda en callarse
    bell: () => shot(sr, 5.5, (t) => [[146.8, 0.5, 2.6], [293.7, 1, 1.9], [370, 0.42, 1.2], [440, 0.4, 1], [587.3, 0.5, 0.8], [796, 0.24, 0.4], [1174.7, 0.18, 0.22]].reduce((v, [hz, a, d], i) => v + a * Math.sin(TAU * hz * t * (1 + (i % 2 ? 0.0012 : 0))) * Math.exp(-t / d), 0) * Math.min(1, t * 400)),
    // La Clavada: dos campanitas suaves que entran después del golpe, para no taparlo.
    chime: () => shot(sr, 1.7, (t) => [1318.5, 1975.5, 2637].reduce((v, hz, i) => (t > 0.09 + i * 0.075 ? v + (1 - i * 0.22) * Math.min(1, (t - 0.09 - i * 0.075) * 120) * bell(t - 0.09 - i * 0.075, hz, 0.5) : v), 0)),
    // La pelota que se va: un silbido finito que baja.
    fly: noisy(15, 1.15, (t) => 850 + 2300 * Math.exp(-t * 2.4), 7, (t) => Math.min(1, t * 14) * Math.exp(-t * 3.2)),
    thud: noisy(8, 0.16, () => 260, 0.8, (t) => Math.exp(-t * 34), false),
    puff: noisy(9, 0.32, (t) => 2400 - 3500 * t, 0.7, (t) => Math.exp(-t * 13)),
    leaves: noisy(10, 0.4, (t) => 3600 - 1500 * t, 0.8, (t) => Math.exp(-t * 9) * (0.6 + 0.4 * Math.sin(t * 90))),
    splash: noisy(11, 0.8, (t) => 900 + 1500 * Math.exp(-t * 8), 0.7, (t) => Math.min(1, t * 60) * Math.exp(-t * 6)),
    pole: () => shot(sr, 0.7, (t) => bell(t, 1870, 0.14) + 0.6 * bell(t, 3115, 0.09)),
    cup: () =>
      shot(sr, 0.75, (t) => {
        let v = 0;
        for (const [at, a] of [[0, 1], [0.09, 0.75], [0.16, 0.55], [0.215, 0.4], [0.26, 0.28], [0.3, 0.18]]) if (t > at) v += a * (wood(t - at, 430) + 0.5 * Math.sin(TAU * 860 * (t - at)) * Math.exp(-(t - at) * 40));
        return v;
      }),
    pop: () => {
      const r = rng(12);
      const f = filter(sr);
      return shot(sr, 0.8, (t) => f(r(), 900 + 3200 * Math.min(1, t * 9), 0.9).band * Math.exp(-t * 15) * 0.8 + [2093, 2637, 3136, 3951].reduce((s, hz, i) => (t > 0.05 + i * 0.045 ? s + 0.16 * bell(t - 0.05 - i * 0.045, hz, 0.16) : s), 0));
    },
    good: () => shot(sr, 1.6, (t) => [523.25, 659.25, 783.99, 1046.5].reduce((s, hz, i) => (t > i * 0.11 ? s + 0.5 * bell(t - i * 0.11, hz, 0.55) : s), 0)),
  };
}

// Las capas de un Golpe según el palo, la fuerza, el piso y cómo salió. Nunca suena dos veces igual.
export function strikeLayers(o: Strike): [name: GolfSound, gain: number, rate: number][] {
  const vary = 0.98 + Math.random() * 0.04;
  const force = 0.55 + 0.45 * Math.min(1, o.power);
  const bad = o.quality === 'bad';
  if (o.kind === 'putt') return [bad ? ['duff', 0.45, vary] : ['putt', 0.6 + 0.35 * o.power, vary * (o.quality === 'perfect' ? 1.06 : 1)]];
  const out: [GolfSound, number, number][] = [[bad ? 'duff' : o.kind, (bad ? 0.85 : 1.25) * force, vary]];
  // El estallido crece con la fuerza: un toquecito no explota. Clavado, revienta entero y más grave.
  if (!bad) out.push(['blast', (o.quality === 'perfect' ? 1.15 : 0.8) * (0.25 + 0.75 * Math.min(1, o.power) ** 1.6) * (o.kind === 'iron' ? 0.8 : 1), vary * (o.kind === 'iron' ? 1.22 : 1) * (o.quality === 'perfect' ? 0.92 : 1)]);
  if (o.sand) out.push(['puff', 0.9 * force, 0.85]);
  else if (o.kind === 'iron' || o.deep) out.push(['turf', (o.deep ? 0.75 : 0.4) * force, vary]);
  if (!bad) out.push(['fly', 0.26 * force, vary]);
  if (o.quality === 'perfect') out.push(['chime', 0.34, 1]);
  return out;
}

const breeze = (): Float32Array => {
  const [r, f, g] = [rng(61), filter(SR), filter(SR)];
  let t = 0;
  return loopLevel(seamless(SR * 8, SR, () => {
    t += 1 / SR;
    const gust = 0.55 + 0.3 * Math.sin((TAU * t) / 8) + 0.15 * Math.sin((TAU * 3 * t) / 8 + 1);
    const n = r();
    return f(n, 260 + 210 * gust, 0.8).band * gust + g(n, 1500, 0.9).band * 0.12; // viento y, muy abajo, el río
  }));
};
const crickets = (): Float32Array => {
  const d = new Float32Array(SR * 7);
  for (const [hz, every, at, amp] of [[4150, 1.4, 0.2, 1], [4620, 1.75, 0.9, 0.6], [3880, 3.5, 2.3, 0.45]]) {
    for (let from = at; from < 7 - 0.4; from += every) for (let i = 0; i < SR * 0.34; i++) {
      const t = i / SR;
      const chirp = Math.max(0, Math.sin(TAU * 17 * t)) ** 1.5 * Math.sin((Math.PI * t) / 0.34);
      d[Math.floor(from * SR) + i] += amp * chirp * Math.sin(TAU * hz * t);
    }
  }
  return loopLevel(d);
};

// Hielo que se acomoda: campanitas muy finas y sueltas, cada tanto.
const crystals = (): Float32Array => {
  const d = new Float32Array(SR * 11);
  for (const [at, hz, amp] of [[0.7, 3136, 0.8], [0.86, 4186, 0.5], [3.9, 3520, 0.6], [4.02, 4699, 0.35], [4.2, 2794, 0.5], [7.6, 3951, 0.7], [7.75, 3136, 0.45], [9.4, 4699, 0.4]]) {
    for (let i = 0; i < SR * 1.5; i++) {
      const t = i / SR;
      d[Math.floor(at * SR) + i] += amp * (Math.sin(TAU * hz * t) + 0.3 * Math.sin(TAU * hz * 1.52 * t) * Math.exp(-t * 8)) * Math.min(1, t * 200) * Math.exp(-t * 3.6);
    }
  }
  return loopLevel(d);
};

// Campanitas de viento colgadas en las ruinas: caños de metal que se tocan de a dos o tres, y un pájaro cada tanto.
const chimes = (): Float32Array => {
  const d = new Float32Array(SR * 14);
  for (const [at, hz, amp] of [[0.6, 1174.7, 0.8], [0.95, 880, 0.6], [1.5, 1480, 0.4], [5.1, 987.8, 0.7], [5.3, 1318.5, 0.5], [9.2, 880, 0.7], [9.7, 1174.7, 0.6], [9.95, 1760, 0.35]]) {
    for (let i = 0; i < SR * 2.6; i++) {
      const t = i / SR;
      d[Math.floor(at * SR) + i] += amp * (Math.sin(TAU * hz * t) + 0.22 * Math.sin(TAU * hz * 2.76 * t) * Math.exp(-t * 7)) * Math.min(1, t * 150) * Math.exp(-t * 2);
    }
  }
  for (const [at, from, to] of [[3.4, 2300, 2900], [3.62, 2900, 2500], [7.4, 2500, 3100], [7.6, 2500, 3100], [7.82, 3000, 2300]]) {
    let phase = 0;
    for (let i = 0; i < SR * 0.17; i++) {
      const k = i / (SR * 0.17);
      phase += (TAU * (from + (to - from) * k)) / SR;
      d[Math.floor(at * SR) + i] += 0.34 * Math.sin(phase) * Math.sin(Math.PI * k) ** 2;
    }
  }
  return loopLevel(d);
};

const AHEAD = 1.5; // s de música agendados por adelantado
const AHEAD_LOADING = 7; // mientras se arma el Hoyo el navegador se traba: la música ya quedó escrita
const MUSIC_GAIN = 1.4;
const HIT_ROOM = 3; // hasta dónde pueden sumar las capas de un Golpe antes del tope
const stored = (key: string): number => {
  const v = parseFloat(readPref(key) ?? '');
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.8;
};

export function createGolfAudio(tune: PieceId) {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let strikes: GainNode | null = null; // el Golpe entero pasa por un tope blando: sus capas se pegan y nunca raspan
  const buffers = new Map<GolfSound, AudioBuffer>();
  // Se preparan de a uno mientras carga el Hoyo: al primer toque ya están.
  const ready = new Map<GolfSound, Float32Array>();
  const todo = Object.entries(bank(SR)) as [GolfSound, () => Float32Array][];
  let waves: Float32Array | null = null;
  const makeWaves = (): Float32Array => {
    const r = rng(21);
    const f = filter(SR);
    return loopLevel(seamless(SR * 6, SR, () => f(r(), 520, 0.6).low));
  };
  // La música: se graba al final, y empieza sola cuando está lista y ya hubo un toque.
  let recording: ReturnType<typeof recordings> | null = recordings(tune);
  const taped = new Map<PieceId, Sounds>();
  let sounds: Sounds | null = null;
  let music: GolfMusic | null = null;
  let mood: Mood = 'full';
  let musicVolume = stored('loop.musicVolume'); // la misma de los karts
  const pump = (): void => void (ctx?.state === 'running' && music?.pump(ctx.currentTime + (mood === 'travel' ? AHEAD_LOADING : AHEAD)));
  const startMusic = (): void => {
    if (!ctx || !master || !sounds || music) return;
    music = createGolfMusic(ctx, master, sounds, quality.level === 'low' || touchEnabled(), musicVolume ** 2 * MUSIC_GAIN);
    music.setMood(mood);
    music.start(tune);
    pump();
    if (!ticking) ticking = setInterval(pump, 250);
  };
  let ticking: ReturnType<typeof setInterval> | 0 = 0;
  let preparing = true;
  const prepare = (): void => {
    const next = todo.shift();
    if (next) ready.set(next[0], next[1]());
    else if (!waves) waves = makeWaves();
    else {
      const step = recording?.next();
      if (!step || step.done) {
        preparing = false;
        recording = null;
        if (step) taped.set(tune, (sounds = step.value));
        return startMusic();
      }
    }
    setTimeout(prepare, 30);
  };
  setTimeout(prepare, 200);
  let volume = stored('loop.volume');
  let muted = readPref('loop.muted') === '1';
  const off = (): boolean => muted || document.hidden;
  const level = (): number => (off() ? 0 : volume * volume);
  // En silencio o con la pestaña tapada se duerme todo: la música sigue después desde donde estaba.
  const apply = (): void => {
    if (!ctx) return;
    master?.gain.setTargetAtTime(level(), ctx.currentTime, 0.03);
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = off() ? 'ambient' : 'playback'; // que el modo silencio del iPhone no calle el juego
    if (!off()) void ctx.resume().catch(() => {});
    else setTimeout(() => void (off() && ctx?.suspend().catch(() => {})), 250);
  };

  // Lo que se escucha de fondo en cada lugar: el mar en la playa; en el cañón, viento y agua lejos, y grillos cuando anochece; en el cielo, campanitas de viento.
  let place: { at: 'beach' | 'canyon' | 'snow' | 'sky'; night: number } = { at: 'beach', night: 0 };
  let air: { beach: GainNode; wind: GainNode | null; night: GainNode | null; ice: GainNode | null; chimes: GainNode | null; load(d: Float32Array): AudioBuffer } | null = null;
  const setAir = (): void => {
    if (!ctx || !master || !air) return;
    const canyon = place.at === 'canyon';
    const windy = place.at !== 'beach';
    if (windy) {
      const loop = (d: Float32Array): GainNode => {
        const [s, g] = [ctx!.createBufferSource(), ctx!.createGain()];
        s.buffer = air!.load(d);
        s.loop = true;
        g.gain.value = 0;
        s.connect(g).connect(master!);
        s.start();
        return g;
      };
      air.wind ??= loop(breeze());
      if (canyon) air.night ??= loop(crickets());
      if (place.at === 'snow') air.ice ??= loop(crystals());
      if (place.at === 'sky') air.chimes ??= loop(chimes());
    }
    air.beach.gain.setTargetAtTime(windy ? 0 : 1, ctx.currentTime, 0.8);
    air.wind?.gain.setTargetAtTime(windy ? 0.075 : 0, ctx.currentTime, 0.8);
    air.chimes?.gain.setTargetAtTime(place.at === 'sky' ? 0.03 : 0, ctx.currentTime, 0.8);
    air.ice?.gain.setTargetAtTime(place.at === 'snow' ? 0.022 : 0, ctx.currentTime, 0.8);
    air.night?.gain.setTargetAtTime(canyon ? 0.05 * Math.max(0, Math.min(1, (place.night - 0.45) / 0.45)) : 0, ctx.currentTime, 0.8);
  };

  const start = (): void => {
    if (ctx) return void (ctx.state !== 'running' && !off() && ctx.resume().catch(() => {}));
    try {
      ctx = new AudioContext();
      const c = ctx;
      master = c.createGain();
      master.gain.value = level();
      master.connect(c.destination);
      const ceiling = c.createWaveShaper();
      ceiling.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh((i / 1024 - 1) * HIT_ROOM));
      strikes = c.createGain();
      strikes.gain.value = 1 / HIT_ROOM; // la curva solo ve de -1 a 1
      strikes.connect(ceiling).connect(master);
      const put = (d: Float32Array): AudioBuffer => {
        const b = c.createBuffer(1, d.length, SR);
        b.getChannelData(0).set(d);
        return b;
      };
      while (todo.length) {
        const [k, make] = todo.shift()!;
        ready.set(k, make());
      }
      for (const [k, d] of ready) buffers.set(k, put(d));
      // Mar de fondo: ruido grave que sube y baja despacio.
      const sea = c.createBufferSource();
      sea.buffer = put((waves ??= makeWaves()));
      sea.loop = true;
      const g = c.createGain();
      g.gain.value = 0.09;
      const lfo = c.createOscillator();
      const depth = c.createGain();
      lfo.frequency.value = 0.11;
      depth.gain.value = 0.055;
      lfo.connect(depth).connect(g.gain);
      const beach = c.createGain();
      sea.connect(g).connect(beach).connect(master);
      sea.start();
      lfo.start();
      air = { beach, wind: null, night: null, ice: null, chimes: null, load: put };
      setAir();
      apply();
      startMusic();
    } catch (e) {
      console.warn('golf audio off', e);
    }
  };
  for (const g of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(g, start, { passive: true });
  document.addEventListener('visibilitychange', apply);

  return {
    play(name: GolfSound, gain = 1, rate = 1, into = master): void {
      const b = buffers.get(name);
      if (!ctx || !into || !b || gain <= 0.01 || off()) return;
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = Math.min(1.25, gain) * 0.8;
      s.connect(g).connect(into);
      s.start();
    },
    strike(o: Strike): void {
      music?.duck(o.kind === 'putt' ? 0.6 : 0.35);
      for (const l of strikeLayers(o)) this.play(...l, strikes);
    },
    // Cada Pista tiene su tema: si cambia, el que suena se apaga y entra el nuevo cuando está grabado.
    setTune(id: PieceId): void {
      if (id === tune) return;
      tune = id;
      music?.stop();
      music = null;
      sounds = taped.get(id) ?? null;
      if (sounds) return startMusic();
      recording = recordings(id);
      if (!preparing) {
        preparing = true;
        setTimeout(prepare, 30);
      }
    },
    setPlace(at: 'beach' | 'canyon' | 'snow' | 'sky', night = 0): void {
      place = { at, night };
      setAir();
    },
    // En qué anda el juego: suma o saca instrumentos.
    mood(m: Mood): void {
      mood = m;
      music?.setMood(m);
      if (m === 'travel') pump();
    },
    get musicVolume() {
      return musicVolume;
    },
    setMusicVolume(v: number): void {
      writePref('loop.musicVolume', String((musicVolume = v)));
      music?.setVolume(v * v * MUSIC_GAIN);
    },
    get muted() {
      return muted;
    },
    get volume() {
      return volume;
    },
    setVolume(v: number): void {
      const on = v > 0; // en cero queda silenciado, y al volver suena como antes
      if (on) writePref('loop.volume', String((volume = Math.min(1, v))));
      if (muted === on) this.toggle();
      else apply();
    },
    toggle(): void {
      muted = !muted;
      writePref('loop.muted', muted ? '1' : '0');
      apply();
    },
  };
}
export type GolfAudio = ReturnType<typeof createGolfAudio>;
