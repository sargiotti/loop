// Sonidos mínimos del golf (G-01), hechos por código. La música y el resto llegan en G-04. Respeta el volumen y el silencio de Loop.
import { filter, loopLevel, rng, seamless, shot } from '../audio/synth';
import { readPref, writePref } from '../prefs';

const TAU = Math.PI * 2;
const SR = 44100;
export type GolfSound = 'tick' | 'swing' | 'hit' | 'putt' | 'nailed' | 'thud' | 'puff' | 'splash' | 'leaves' | 'pole' | 'cup' | 'pop' | 'good' | 'club';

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
  const click = (seed: number): ((t: number) => number) => {
    const r = rng(seed);
    return (t) => r() * Math.exp(-t * 700);
  };
  return {
    tick: () => shot(sr, 0.07, (t) => Math.sin(TAU * 1250 * t) * Math.exp(-t * 90)),
    club: () => shot(sr, 0.06, (t) => Math.sin(TAU * 620 * t) * Math.exp(-t * 80)),
    swing: noisy(3, 0.3, (t) => 500 + 2600 * Math.sin(Math.min(1, t / 0.22) * Math.PI * 0.5), 1.6, (t) => Math.sin(Math.min(1, t / 0.28) * Math.PI) ** 2),
    hit: () => {
      const c = click(5);
      return shot(sr, 0.22, (t) => wood(t, 720) + c(t) * 0.9 + 0.5 * Math.sin(TAU * 150 * t) * Math.exp(-t * 34));
    },
    putt: () => {
      const c = click(6);
      return shot(sr, 0.12, (t) => wood(t, 980) * 0.8 + c(t) * 0.35);
    },
    nailed: () => {
      const c = click(7);
      return shot(sr, 1.5, (t) => (wood(t, 760) + c(t)) * 1.1 + 0.42 * (bell(t, 1318.5, 0.5) + (t > 0.07 ? bell(t - 0.07, 1975.5, 0.6) : 0) + (t > 0.14 ? 0.7 * bell(t - 0.14, 2637, 0.5) : 0)));
    },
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

export function createGolfAudio() {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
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
  const prepare = (): void => {
    const next = todo.shift();
    if (next) ready.set(next[0], next[1]());
    else if (!waves) waves = makeWaves();
    else return;
    setTimeout(prepare, 30);
  };
  setTimeout(prepare, 200);
  const stored = parseFloat(readPref('loop.volume') ?? '');
  let volume = Number.isFinite(stored) ? Math.max(0, Math.min(1, stored)) : 0.8;
  let muted = readPref('loop.muted') === '1';
  const level = (): number => (muted || document.hidden ? 0 : volume * volume);
  const apply = (): void => void (ctx && master?.gain.setTargetAtTime(level(), ctx.currentTime, 0.03));

  const start = (): void => {
    if (ctx) return void (ctx.state === 'suspended' && ctx.resume().catch(() => {}));
    try {
      ctx = new AudioContext();
      const c = ctx;
      master = c.createGain();
      master.gain.value = level();
      master.connect(c.destination);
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
      sea.connect(g).connect(master);
      sea.start();
      lfo.start();
    } catch (e) {
      console.warn('golf audio off', e);
    }
  };
  for (const g of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(g, start, { passive: true });
  document.addEventListener('visibilitychange', apply);

  return {
    play(name: GolfSound, gain = 1, rate = 1): void {
      const b = buffers.get(name);
      if (!ctx || !master || !b || gain <= 0.01) return;
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = Math.min(1, gain) * 0.8;
      s.connect(g).connect(master);
      s.start();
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
