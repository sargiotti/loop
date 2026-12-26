// Música lo-fi del golf (G-04): toca las partituras de music-score.ts con instrumentos hechos por código y le da el color de cinta gastada.
// Recibe cualquier BaseAudioContext y los tiempos explícitos: el juego y las pruebas para escuchar usan lo mismo.
import { createSequencer } from '../audio/score';
import { filter, rng, seamless, shot } from '../audio/synth';
import { instrumentsOf, PIECES, STEPS } from './music-score';
import type { Inst, Note, PieceId } from './music-score';

const TAU = Math.PI * 2;
const SR = 24000; // alcanza: la cinta corta los agudos antes
const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

// ---- instrumentos ----------------------------------------------------------------------------------------------
// Cada uno se graba en pocas notas; las demás salen de cambiarle la velocidad a la más cercana.
type Tone = (f: number, seed: number) => Float32Array;
const keys: Tone = (f) =>
  shot(SR, 3.4, (t) => {
    const w = TAU * f * t;
    const body = Math.sin(w + (0.95 * Math.exp(-t * 2.6) + 0.16) * Math.sin(w)) * Math.exp(-t * (0.75 + f / 700));
    const tine = Math.sin(w + 0.42 * Math.exp(-t * 16) * Math.sin(w * 7.01)) * Math.exp(-t * 2.2);
    return Math.tanh((0.7 * body + 0.4 * tine) * 1.15) * Math.min(1, t * 260);
  });

// Cuerda pulsada: un golpe de ruido que da vueltas por un retardo afinado y se va apagando.
function string(f: number, seed: number, seconds: number, dull: number, hold: number, pick: number): Float32Array {
  const r = rng(seed);
  const period = SR / f;
  const n = Math.floor(period - dull - 0.2);
  const frac = period - dull - n;
  const c = (1 - frac) / (1 + frac); // pasatodo: afina lo que no entra en muestras enteras
  const line = new Float32Array(n);
  let lp = 0;
  const raw = Float32Array.from({ length: n }, () => (lp += (r() - lp) * 0.42));
  const at = Math.max(1, Math.round(n * pick));
  for (let i = 0; i < n; i++) line[i] = raw[i] - raw[(i - at + n) % n]; // dónde se pulsa la cuerda
  const mean = line.reduce((a, v) => a + v, 0) / n;
  for (let i = 0; i < n; i++) line[i] -= mean;
  const loss = 0.001 ** (1 / (f * hold)); // `hold`: s hasta callarse
  let [i, prev, ax, ay] = [0, 0, 0, 0];
  const box = [filter(SR), filter(SR)];
  return shot(SR, seconds, () => {
    const x = line[i];
    const y = ((1 - dull) * x + dull * prev) * loss;
    prev = x;
    const out = c * y + ax - c * ay;
    ax = y;
    ay = out;
    line[i] = out;
    i = (i + 1) % n;
    return x + 0.5 * box[0](x, 118, 2.2).band + 0.4 * box[1](x, 230, 2).band;
  });
}
const guitar: Tone = (f, seed) => string(f, seed, 2.6, 0.5, 3.6 * (220 / f) ** 0.5, 0.21);
const uke: Tone = (f, seed) => string(f, seed, 1.1, 0.44, 1.1, 0.28);
const pad: Tone = (f, seed) => {
  let t = 0;
  const p = Array.from({ length: 3 }, (_, k) => ({ f: f * [0.9968, 1, 1.0034][k], at: (seed * 0.37 + k * 0.31) % 1 }));
  const d = seamless(SR * 4, SR, () => {
    t += 1 / SR;
    let v = 0;
    for (const o of p) for (let n = 1; n <= 5; n++) v += Math.sin(TAU * (o.f * n * t + o.at * n)) / n ** 1.9;
    return v * (0.85 + 0.15 * Math.sin(TAU * 0.25 * t)) * 0.2;
  });
  return d;
};
const bass: Tone = (f) => shot(SR, 1.9, (t) => Math.tanh((Math.sin(TAU * f * t) + 0.42 * Math.sin(TAU * 2 * f * t) * Math.exp(-t * 3) + 0.2 * Math.sin(TAU * 3 * f * t) * Math.exp(-t * 6)) * 1.3) * Math.min(1, t * 110) * Math.exp(-t * 1.25));
const bar = (partials: readonly [ratio: number, amp: number, decay: number][], seconds: number, tap: number): Tone => (f, seed) => {
  const r = rng(seed);
  const n = filter(SR);
  return shot(SR, seconds, (t) => partials.reduce((v, [k, a, d]) => v + a * Math.sin(TAU * f * k * t) * Math.exp(-t * d * (f / 440) ** 0.35), 0) * Math.min(1, t * 500) + tap * n(r(), 900, 1).band * Math.exp(-t * 130));
};
const marimba = bar([[1, 1, 3.6], [3.98, 0.24, 13], [9.9, 0.08, 34]], 1.5, 1.1);
const kalimba = bar([[1, 1, 3.1], [2, 0.16, 5], [5.4, 0.13, 20], [8.6, 0.05, 32]], 1.7, 0.8);
// Cajita de música: peine de metal, limpio y cortito, con un tic al soltar la púa.
const bell = bar([[1, 1, 2.3], [2.002, 0.1, 4], [6.27, 0.17, 17], [11.3, 0.05, 40]], 2.4, 0.3);
// Tambor de acero, suave: la octava entra un poco después y tiembla.
const steel: Tone = (f) => shot(SR, 1.9, (t) => (Math.sin(TAU * f * t) * Math.exp(-t * 3) + 0.5 * Math.min(1, t * 45) * Math.sin(TAU * 2.003 * f * t) * Math.exp(-t * 3.6) + 0.2 * Math.sin(TAU * 3.01 * f * t) * Math.exp(-t * 8) + 0.1 * Math.sin(TAU * 4.2 * f * t) * Math.exp(-t * 16)) * (1 + 0.1 * Math.sin(TAU * 5.6 * t)) * Math.min(1, t * 240));
const flute: Tone = (f, seed) => {
  const r = rng(seed);
  const air = filter(SR);
  let phase = 0;
  return shot(SR, 3.2, (t) => {
    const deep = Math.min(1, Math.max(0, (t - 0.22) / 0.4));
    phase += (f * (1 + 0.0062 * deep * Math.sin(TAU * 5.1 * t) - 0.02 * Math.exp(-t * 38))) / SR; // entra apenas desde abajo
    return (Math.sin(TAU * phase) + 0.13 * Math.sin(TAU * 2 * phase) + 0.05 * Math.sin(TAU * 3 * phase)) * (1 - 0.06 * deep * Math.sin(TAU * 5.1 * t)) * Math.min(1, t * 26) + air(r(), f * 1.02, 3).band * (0.1 + 0.4 * Math.exp(-t * 26));
  });
};
const felt: Tone = (f, seed) => {
  const r = rng(seed);
  const thump = filter(SR);
  const parts = Array.from({ length: 8 }, (_, k) => ({ f: f * (k + 1) * Math.sqrt(1 + 0.00035 * (k + 1) ** 2), a: 1 / (k + 1) ** 1.75, d: (0.8 + 0.75 * k) * (f / 330) ** 0.4 }));
  return shot(SR, 3.6, (t) => {
    let v = 0;
    for (const p of parts) v += p.a * (Math.sin(TAU * p.f * 0.9995 * t) + Math.sin(TAU * p.f * 1.0006 * t)) * Math.exp(-t * p.d);
    return v * Math.min(1, t * 150) + 1.2 * thump(r(), 260, 1).low * Math.exp(-t * 60);
  });
};
const TONES: Partial<Record<Inst, { make: Tone; at: readonly number[]; loop?: boolean }>> = {
  keys: { make: keys, at: [53, 59, 65, 71] }, guitar: { make: guitar, at: [53, 58, 63, 68, 73] }, uke: { make: uke, at: [65, 70, 75, 80] },
  pad: { make: pad, at: [56, 64], loop: true }, bass: { make: bass, at: [35, 42] }, marimba: { make: marimba, at: [62, 70, 78] }, steel: { make: steel, at: [68, 74, 80] },
  flute: { make: flute, at: [71, 76, 81] }, kalimba: { make: kalimba, at: [68, 75, 82] }, felt: { make: felt, at: [70, 76, 81] }, bell: { make: bell, at: [70, 77, 84] },
};
const DRUMS: Partial<Record<Inst, () => Float32Array>> = {
  kick: () => shot(SR, 0.34, (t) => Math.tanh(1.6 * Math.sin(TAU * (47 * t + 2.1 * (1 - Math.exp(-t * 34)))) * Math.exp(-t * 11))),
  snare: () => {
    const [r, f] = [rng(31), filter(SR)];
    return shot(SR, 0.26, (t) => f(r(), 1700, 0.7).band * Math.exp(-t * 19) * 1.5 + 0.5 * Math.sin(TAU * 188 * t) * Math.exp(-t * 32));
  },
  rim: () => shot(SR, 0.09, (t) => (Math.sin(TAU * 1620 * t) + 0.7 * Math.sin(TAU * 540 * t)) * Math.exp(-t * 85)),
  hat: () => {
    const [r, f] = [rng(32), filter(SR)];
    return shot(SR, 0.09, (t) => f(r(), 7200, 1.1).band * Math.exp(-t * 62));
  },
  shaker: () => {
    const [r, f] = [rng(33), filter(SR)];
    return shot(SR, 0.13, (t) => f(r(), 5600, 1.2).band * Math.min(1, t * 42) * Math.exp(-t * 34));
  },
  // Cascabeles: muchas campanitas que no afinan entre sí, sacudidas dos veces.
  sleigh: () => {
    const r = rng(34);
    const jingle = Array.from({ length: 14 }, () => ({ f: 5200 + r() * 2600, p: r() * 3, d: 15 + 7 * Math.abs(r()) }));
    return shot(SR, 0.32, (t) => jingle.reduce((v, j) => v + Math.sin(TAU * j.f * t + j.p) * (Math.min(1, t * 90) * Math.exp(-t * j.d) + (t > 0.075 ? 0.6 * Math.exp(-(t - 0.075) * j.d) : 0)), 0) * 0.16);
  },
};
// Disco viejo: soplido parejo y algún chasquido.
function dust(): Float32Array {
  const [r, pops, f, g] = [rng(41), rng(42), filter(SR), filter(SR)];
  let pop = 0;
  return seamless(SR * 7, SR / 4, () => {
    if (Math.abs(pops()) < 0.00042) pop = pops();
    const v = f(r(), 2600, 0.5).band * 0.011 + g(pop, 2100, 1).band * 0.5;
    pop *= 0.35;
    return v;
  });
}

const LEVEL: Record<Inst, number> = {
  keys: 0.2, guitar: 0.23, uke: 0.13, pad: 0.17, bass: 0.36, marimba: 0.34, steel: 0.2, flute: 0.19, kalimba: 0.24, felt: 0.3, bell: 0.25, kick: 0.46, snare: 0.24, rim: 0.13, hat: 0.11, shaker: 0.13, sleigh: 0.1,
};
const PAN: Partial<Record<Inst, number>> = { keys: -0.12, guitar: -0.22, uke: 0.32, marimba: 0.14, kalimba: 0.26, steel: 0.1, hat: 0.24, shaker: -0.32, rim: 0.2, bell: 0.2, sleigh: -0.26 };
const ECHO: Partial<Record<Inst, number>> = { keys: 0.22, guitar: 0.16, uke: 0.16, pad: 0.2, marimba: 0.32, steel: 0.36, flute: 0.42, kalimba: 0.42, felt: 0.34, bell: 0.46, snare: 0.12, rim: 0.22, sleigh: 0.2 };

// La música no se corta en toda la Ronda: según el momento, bajan o vuelven instrumentos.
export type Mood = 'full' | 'aim' | 'swing' | 'green' | 'putt' | 'travel';
const MOODS: Record<Mood, { drums: number; lead: number; uke: number }> = {
  full: { drums: 1, lead: 1, uke: 1 },
  aim: { drums: 0.8, lead: 0.9, uke: 0.9 },
  swing: { drums: 0.3, lead: 0.35, uke: 0.6 },
  green: { drums: 0, lead: 0.8, uke: 0.55 },
  putt: { drums: 0, lead: 0.3, uke: 0.35 },
  travel: { drums: 0, lead: 0.4, uke: 0.8 },
};
const LEADS: readonly Inst[] = ['marimba', 'steel', 'flute', 'kalimba', 'felt', 'bell'];
const partOf = (inst: Inst): 'drums' | 'lead' | 'uke' | null => (inst in DRUMS ? 'drums' : LEADS.includes(inst) ? 'lead' : inst === 'uke' ? 'uke' : null);

export interface Sounds { tones: Map<string, Float32Array>; dust: Float32Array }
// Las grabaciones se hacen de a una, para no trabar la pantalla de carga: cada paso es una nota.
export function* recordings(id: PieceId): Generator<void, Sounds> {
  const used = instrumentsOf(id);
  const tones = new Map<string, Float32Array>();
  for (const [inst, t] of Object.entries(TONES)) {
    if (!used.has(inst as Inst)) continue;
    for (const m of t.at) {
      tones.set(inst + m, t.make(hz(m), m * 7 + inst.length));
      yield;
    }
  }
  for (const [inst, make] of Object.entries(DRUMS)) tones.set(inst, make());
  yield;
  return { tones, dust: dust() };
}

export function createGolfMusic(ctx: BaseAudioContext, to: AudioNode, sounds: Sounds, low = false, volume = 1) {
  const buffer = (d: Float32Array): AudioBuffer => {
    const b = ctx.createBuffer(1, d.length, SR);
    b.getChannelData(0).set(d);
    return b;
  };
  const buffers = new Map([...sounds.tones].map(([k, d]) => [k, buffer(d)]));
  const gain = (dest: AudioNode, v: number): GainNode => {
    const g = ctx.createGain();
    g.gain.value = v;
    g.connect(dest);
    return g;
  };
  const biquad = (dest: AudioNode, type: BiquadFilterType, f: number, q = 0.6): BiquadFilterNode => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(dest);
    return b;
  };
  const stops: (() => void)[] = []; // lo que suena siempre, para poder apagarlo
  // Cinta: satura apenas, pierde los agudos y la velocidad tiembla un poquito.
  const loud = gain(to, volume);
  const out = gain(loud, 1); // le hace lugar al golpe
  const wow = ctx.createDelay(0.05);
  wow.delayTime.value = 0.012;
  wow.connect(out);
  if (!low) {
    for (const [f, depth] of [[0.43, 0.0011], [5.3, 0.000035]]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      o.connect(gain(wow.delayTime as unknown as AudioNode, depth));
      o.start();
      stops.push(() => o.stop());
    }
  }
  const tape = ctx.createWaveShaper();
  tape.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 1.7) / Math.tanh(1.7));
  tape.connect(biquad(wow, 'lowpass', 6200));
  const mix = biquad(gain(tape, 0.34), 'highpass', 38); // entra bajito: la cinta redondea, no rompe
  // El bombo le hace lugar: lo demás baja un instante.
  const soft = gain(mix, 1);
  let echo: AudioNode | null = null;
  if (!low) {
    const room = ctx.createConvolver();
    const rate = ctx.sampleRate; // la sala sí tiene que ir a la velocidad del contexto
    const n = Math.round(rate * 1.5);
    const ir = ctx.createBuffer(2, n, rate);
    for (const ch of [0, 1]) {
      const [r, d] = [rng(51 + ch), ir.getChannelData(ch)];
      let lp = 0;
      for (let i = 0; i < n; i++) d[i] = (lp += (r() - lp) * (8000 / rate)) * Math.exp((-i / rate) * 4.2) * Math.min(1, i / (rate * 0.012));
    }
    room.buffer = ir;
    room.connect(gain(mix, 0.75));
    echo = room;
  }
  const strips = new Map<Inst, AudioNode>();
  const faders = new Map<Inst, GainNode>();
  let mood: Mood = 'full';
  const levelOf = (inst: Inst): number => {
    const p = partOf(inst);
    return p ? MOODS[mood][p] : 1;
  };
  const strip = (inst: Inst): AudioNode => {
    let s = strips.get(inst);
    if (!s) {
      const g = gain(inst === 'kick' ? mix : soft, levelOf(inst));
      faders.set(inst, g);
      s = g;
      if (echo && ECHO[inst]) g.connect(gain(echo, ECHO[inst]!));
      if (PAN[inst] !== undefined && !low) {
        const p = ctx.createStereoPanner();
        p.pan.value = PAN[inst]!;
        p.connect(g);
        s = p;
      }
      if (inst === 'pad') s = biquad(s, 'lowpass', 1500);
      if (inst === 'keys' && !low) {
        // Trémolo lento del piano eléctrico.
        const t = gain(s, 1);
        const o = ctx.createOscillator();
        o.frequency.value = 3.4;
        o.connect(gain(t.gain as unknown as AudioNode, 0.12));
        o.start();
        stops.push(() => o.stop());
        s = t;
      }
      strips.set(inst, s);
    }
    return s;
  };
  const hiss = ctx.createBufferSource();
  hiss.buffer = buffer(sounds.dust);
  hiss.loop = true;
  hiss.connect(gain(wow, 0.5));
  hiss.start();
  stops.push(() => hiss.stop());

  const live = new Set<AudioBufferSourceNode>();
  function play(n: Note, at: number, stepTime: number): void {
    const s = ctx.createBufferSource();
    const g = ctx.createGain();
    const tone = TONES[n.inst];
    const vol = LEVEL[n.inst] * n.vel;
    if (tone) {
      const near = tone.at.reduce((a, b) => (Math.abs(b - n.midi) < Math.abs(a - n.midi) ? b : a));
      s.buffer = buffers.get(n.inst + near)!;
      s.playbackRate.value = hz(n.midi) / hz(near);
      const [attack, release] = n.inst === 'pad' ? [0.5, 0.9] : [0, n.inst === 'flute' ? 0.09 : n.inst === 'bass' ? 0.05 : 0.22];
      const end = at + Math.max(attack, n.len * stepTime);
      g.gain.setValueAtTime(attack ? 0 : vol, at);
      if (attack) g.gain.linearRampToValueAtTime(vol, at + attack);
      g.gain.setValueAtTime(vol, end);
      g.gain.linearRampToValueAtTime(0, end + release);
      s.loop = !!tone.loop;
      s.start(at, tone.loop ? (n.midi * 0.618) % 1 : 0);
      s.stop(end + release + 0.01);
    } else {
      s.buffer = buffers.get(n.inst)!;
      g.gain.value = vol;
      s.start(at);
      if (n.inst === 'kick') {
        soft.gain.setTargetAtTime(1 - 0.24 * n.vel * MOODS[mood].drums, at, 0.012);
        soft.gain.setTargetAtTime(1, at + 0.07, 0.11);
      }
    }
    s.connect(g).connect(strip(n.inst));
    live.add(s);
    s.onended = () => {
      live.delete(s);
      s.disconnect();
      g.disconnect();
    };
  }

  let piece = PIECES.orilla;
  let seq: ReturnType<typeof createSequencer> | null = null;
  return {
    setVolume(v: number): void {
      loud.gain.setTargetAtTime(v, ctx.currentTime, 0.03);
    },
    // Los instrumentos entran y salen despacio, sin que se note el cambio.
    setMood(m: Mood): void {
      if (m === mood) return;
      const slow = m === 'swing' || m === 'putt' ? 0.18 : 0.7;
      mood = m;
      for (const [inst, g] of faders) g.gain.setTargetAtTime(levelOf(inst), ctx.currentTime, slow);
    },
    duck(to = 0.6, at = ctx.currentTime): void {
      out.gain.cancelScheduledValues(at);
      out.gain.setTargetAtTime(to, at, 0.012);
      out.gain.setTargetAtTime(1, at + 0.22, 0.25);
    },
    start(id: PieceId, at = ctx.currentTime): void {
      piece = PIECES[id];
      seq = createSequencer(at + 0.05, { bpm: piece.bpm, lastLapBpm: piece.bpm });
    },
    // Agenda lo que empieza antes de `until`.
    pump(until: number, now = ctx.currentTime): void {
      let [notes, at]: [Note[], number] = [[], -1];
      seq?.pump(now, until, (b, step, time, _, stepTime) => {
        if (b !== at) notes = piece.bar((at = b) % piece.bars);
        const swing = step % 2 ? piece.swing * stepTime : 0;
        for (const n of notes) if (n.step === step) play(n, time + swing + n.late, stepTime);
      });
    },
    // Se apaga de a poco y suelta todo: entra la de otra Pista.
    stop(): void {
      seq = null;
      loud.gain.setTargetAtTime(0, ctx.currentTime, 0.35);
      setTimeout(() => {
        for (const s of live) s.stop();
        for (const s of stops) s();
        loud.disconnect();
      }, 2200);
    },
    get voices(): number {
      return live.size;
    },
  };
}
export type GolfMusic = ReturnType<typeof createGolfMusic>;
export const secondsOf = (id: PieceId): number => (PIECES[id].bars * STEPS * 15) / PIECES[id].bpm;
