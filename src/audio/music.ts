// Toca la música de Carrera (S-02): la partitura de score.ts con los instrumentos de race-synth.ts. Recibe cualquier
// BaseAudioContext y los tiempos explícitos: el juego y la medición sin tiempo real usan lo mismo.
import { audioConfig } from './audio-config';
import { base, midiHz } from './race-synth';
import type { RaceSoundBank } from './race-synth';
import { barNotes, createSequencer } from './score';
import type { Note, Piece, Sequencer } from './score';
import type { MusicCue } from './race-events';

const RELEASE_STOP = 0.03; // s: caída al cortar una tanda
const CALM_AFTER = 2.6; // s entre el remate de llegada y la capa tranquila
const CALM_BPM = 78;
const STINGER_GAIN = 1.8; // los remates suenan por encima de la pieza

// Volumen de cada instrumento respecto de la mezcla.
const LEVEL: Record<Note['inst'], number> = {
  organ: 0.2, lead: 0.2, choir: 0.34, bass: 0.34, brass: 0.22, kick: 0.6, snare: 0.22, anvil: 0.17, hat: 0.09, tom: 0.3, crash: 0.16,
};
const PAN: Partial<Record<Note['inst'], number>> = { choir: -0.25, lead: 0.15, brass: 0.3, hat: 0.35, anvil: -0.35, snare: 0.1, crash: -0.15 };

// Una tanda es todo lo agendado de una pieza: se puede cortar entera sin dejar notas colgadas.
interface Run {
  out: GainNode;
  inputs: Partial<Record<Note['inst'], AudioNode>>;
  live: Set<AudioBufferSourceNode>;
}

export function createMusic(ctx: BaseAudioContext, to: AudioNode, bank: RaceSoundBank, low: boolean, volume = 1) {
  const c = audioConfig;
  const gain = (dest: AudioNode, value: number): GainNode => {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(dest);
    return g;
  };
  const volumeNode = gain(to, volume);
  const levelNode = gain(volumeNode, c.music);
  const duckNode = gain(levelNode, 1);
  let level = c.music;

  const newRun = (): Run => ({ out: gain(duckNode, 1), inputs: {}, live: new Set() });
  const inputOf = (run: Run, inst: Note['inst']): AudioNode => {
    let n = run.inputs[inst];
    if (!n) {
      const pan = PAN[inst];
      if (pan !== undefined && !low && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        p.connect(run.out);
        n = p;
      } else n = run.out;
      run.inputs[inst] = n;
    }
    return n;
  };
  const kill = (run: Run | null, at: number): void => {
    if (!run) return;
    run.out.gain.cancelScheduledValues(at);
    run.out.gain.setTargetAtTime(0, at, RELEASE_STOP / 3);
    for (const s of run.live) s.stop(at + RELEASE_STOP * 3);
    if (!run.live.size) run.out.disconnect();
  };

  function play(run: Run, n: Note, at: number, stepTime: number, transpose: number): void {
    const s = ctx.createBufferSource();
    const dur = n.len * stepTime;
    let midi = n.midi + transpose;
    let attack = 0;
    let release = 0;
    if (sunny && (n.inst === 'organ' || n.inst === 'lead')) {
      s.buffer = bank.steel;
      while (midi < 60) midi += 12;
      s.playbackRate.value = midiHz(midi) / midiHz(74);
    } else if (n.inst === 'organ' || n.inst === 'lead') {
      const high = midi >= 64;
      s.buffer = bank[high ? 'organHigh' : 'organLow'];
      s.playbackRate.value = midiHz(midi) / midiHz(high ? base.organHigh : base.organLow);
      s.loop = true;
      attack = n.inst === 'lead' ? 0.012 : 0.05;
      release = n.inst === 'lead' ? 0.07 : 0.16;
    } else if (n.inst === 'choir') {
      const name = midi < 55 ? 'choirLow' : midi < 66 ? 'choirMid' : 'choirHigh';
      s.buffer = bank[name];
      s.playbackRate.value = midiHz(midi) / midiHz(base[name]);
      s.loop = true;
      attack = 0.22;
      release = 0.35;
    } else if (n.inst === 'bass' || n.inst === 'brass') {
      s.buffer = bank[n.inst];
      if (n.inst === 'bass') while (midi > 45) midi -= 12;
      s.playbackRate.value = midiHz(midi) / midiHz(base[n.inst]);
    } else s.buffer = bank[n.inst];
    const vol = LEVEL[n.inst] * n.vel;
    const g = ctx.createGain();
    g.connect(inputOf(run, n.inst));
    s.connect(g);
    if (s.loop) {
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vol, at + attack);
      g.gain.setValueAtTime(vol, at + Math.max(attack, dur));
      g.gain.linearRampToValueAtTime(0, at + Math.max(attack, dur) + release);
      s.start(at, ((n.midi * 0.618) % 1) * s.buffer!.duration); // cada nota entra en otro punto del batido
      s.stop(at + Math.max(attack, dur) + release + 0.01);
    } else {
      g.gain.value = vol;
      s.start(at);
      if (n.inst === 'bass' || n.inst === 'brass') {
        g.gain.setValueAtTime(vol, at + dur);
        g.gain.linearRampToValueAtTime(0, at + dur + 0.04);
        s.stop(at + dur + 0.05);
      }
    }
    run.live.add(s);
    s.onended = () => {
      run.live.delete(s);
      s.disconnect();
      g.disconnect();
    };
  }

  // Playa (M-00): la misma partitura en re mayor, con tambor de acero en vez de órgano y sin coro ni yunque.
  let sunny = false;
  const MAJOR: Record<number, number> = { 5: 1, 10: 1, 0: 1 }; // fa, si bemol y do suben medio tono
  const brighten = (notes: Note[]): Note[] =>
    notes.filter((n) => n.inst !== 'choir' && n.inst !== 'anvil').map((n) => (n.midi ? { ...n, midi: n.midi + (MAJOR[n.midi % 12] ?? 0) } : n));

  let mode: MusicCue['mode'] | 'off' = 'off';
  let lastLap = false;
  let run: Run | null = null;
  let extra: Run | null = null; // remates y golpe de última vuelta
  let seq: Sequencer | null = null;
  let calmFrom = 0;

  const chord = (at: number, inst: Note['inst'], midis: number[], seconds: number, vel: number, transpose = 0): void => {
    if (!extra) (extra = newRun()).out.gain.value = STINGER_GAIN;
    for (const m of midis) play(extra, { step: 0, inst, midi: m, len: 1, vel }, at, seconds, transpose);
  };

  function setCue(cue: MusicCue, at = ctx.currentTime): void {
    if (cue.mode !== mode) {
      kill(run, at);
      mode = cue.mode;
      run = newRun();
      const calm = mode === 'calm';
      seq = createSequencer(calm ? Math.max(at, calmFrom) : at + 0.02, {
        get bpm() {
          return calm ? CALM_BPM : audioConfig.bpm;
        },
        get lastLapBpm() {
          return audioConfig.lastLapBpm;
        },
      });
      lastLap = false;
    }
    if (mode === 'race' && cue.lastLap !== lastLap) {
      lastLap = cue.lastLap;
      seq!.setIntensity(lastLap ? 1 : 0);
    }
  }

  return {
    setCue,
    setSunny(on: boolean): void {
      sunny = on;
    },
    // Agenda lo que empieza antes de `until`.
    pump(until: number, now = ctx.currentTime): void {
      if (level !== c.music) levelNode.gain.setTargetAtTime((level = c.music), now, 0.05);
      if (!seq || !run || mode === 'off') return;
      const piece: Piece = mode === 'race' ? 'theme' : mode;
      const into = run;
      let notes: Note[] = [];
      let bar = -1;
      seq.pump(now, until, (b, step, time, intensity, stepTime) => {
        if (b !== bar) {
          notes = barNotes(piece, (bar = b), intensity, low);
          if (sunny) notes = brighten(notes);
        }
        for (const n of notes) if (n.step === step) play(into, n, time, stepTime, intensity > 0 ? 1 : 0); // última vuelta: medio tono arriba
      });
    },
    // Golpe de aviso de la última vuelta (la subida entra en el compás siguiente).
    lastLapHit(at = ctx.currentTime): void {
      chord(at, 'brass', [50, 57, 62], 0.55, 1);
      chord(at, 'crash', [0], 1, 1.3);
      chord(at, 'kick', [0], 1, 1);
    },
    // Remate de llegada: brillante (podio, en el relativo mayor) o sombrío.
    finish(bright: boolean, at = ctx.currentTime): void {
      kill(run, at);
      run = null;
      mode = 'off';
      calmFrom = at + CALM_AFTER;
      const step = 0.24;
      chord(at, 'crash', [0], 1, 1.2);
      chord(at, 'kick', [0], 1, 1);
      if (bright) {
        chord(at, 'brass', [46, 50, 53], step, 0.9);
        chord(at + step, 'brass', [48, 52, 55], step, 0.9);
        chord(at + step * 2, 'brass', [53, 57, 60], 0.8, 1);
        chord(at, 'organ', [58, 62, 65], step, 0.6);
        chord(at + step, 'organ', [60, 64, 67], step, 0.6);
        chord(at + step * 2, 'organ', [41, 53, 65, 69, 72, 77], 1.6, 0.9);
        chord(at + step * 2, 'crash', [0], 1, 1.1);
        chord(at + step * 2, 'choir', [77, 81], 1.5, 0.8);
      } else {
        chord(at, 'organ', [38, 46, 50, 55], 0.8, 0.9);
        chord(at + 0.8, 'organ', [38, 45, 50, 53], 1.3, 0.9);
        chord(at, 'choir', [50, 53], 2, 0.8);
        chord(at + 0.8, 'tom', [0], 1, 0.9);
        chord(at + 0.8, 'anvil', [0], 1, 0.6);
      }
    },
    // Baja un momento para que se oiga un aviso.
    duck(at = ctx.currentTime): void {
      duckNode.gain.cancelScheduledValues(at);
      duckNode.gain.setTargetAtTime(1 - c.duck, at, 0.015);
      duckNode.gain.setTargetAtTime(1, at + 0.35, 0.18);
    },
    setVolume(v: number, at = ctx.currentTime): void {
      volumeNode.gain.setTargetAtTime(v, at, 0.03);
    },
    // Corta todo (Carrera nueva o salida).
    stop(at = ctx.currentTime): void {
      kill(run, at);
      kill(extra, at);
      run = extra = null;
      seq = null;
      mode = 'off';
      calmFrom = 0;
    },
    get voices(): number {
      return (run?.live.size ?? 0) + (extra?.live.size ?? 0);
    },
  };
}
export type Music = ReturnType<typeof createMusic>;
