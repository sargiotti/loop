// Lo que rodea a la Carrera (S-02): los avisos, el ambiente de la Pista y el eco de la cripta.
import { audioConfig } from './audio-config';
import type { RaceEvent, RaceEventKind, Spot } from './race-events';
import type { RaceSoundBank, RaceSoundName } from './race-synth';

const RANGE = 40; // m a los que dejan de oírse los avisos de otros karts
const LOOKS: Record<Exclude<RaceEventKind, 'finish'>, { sound: RaceSoundName; vol: number; duck: boolean }> = {
  light: { sound: 'light', vol: 0.75, duck: true },
  go: { sound: 'go', vol: 1, duck: true },
  box: { sound: 'box', vol: 0.5, duck: false },
  roll: { sound: 'roll', vol: 0.3, duck: false },
  got: { sound: 'got', vol: 0.45, duck: true },
  throw: { sound: 'throw', vol: 0.55, duck: true },
  drop: { sound: 'drop', vol: 0.55, duck: true },
  bounce: { sound: 'bounce', vol: 0.45, duck: false },
  nutHit: { sound: 'nutHit', vol: 0.85, duck: true },
  oilHit: { sound: 'oilHit', vol: 0.75, duck: true },
  lap: { sound: 'lap', vol: 0.5, duck: true },
  lastLap: { sound: 'lastLap', vol: 0.8, duck: true },
  respawn: { sound: 'respawn', vol: 0.4, duck: false },
  trick: { sound: 'trick', vol: 0.6, duck: false },
  toll: { sound: 'toll', vol: 0.9, duck: false },
  horn: { sound: 'horn', vol: 0.9, duck: false },
  bellHit: { sound: 'toll', vol: 1, duck: true },
  truckHit: { sound: 'truckHit', vol: 0.85, duck: true },
};

// En la playa el péndulo es un ancla que chirría y lo que cruza, un cangrejo que hace sonar las pinzas.
const BEACH: Partial<Record<RaceEventKind, { sound: RaceSoundName; vol: number; duck: boolean }>> = {
  toll: { sound: 'creak', vol: 0.8, duck: false },
  horn: { sound: 'claws', vol: 0.9, duck: false },
  bellHit: { sound: 'truckHit', vol: 0.9, duck: true },
};
export type Place = 'cathedral' | 'beach' | 'other';
// Isla Volcán (I-01): cuánto se oye cada cosa donde está el kart, de 0 a 1.
export interface Zone { river: number; lava: number; cave: number; sea: number }

export interface Listener extends Spot {
  heading: number;
}

export function createStage(ctx: BaseAudioContext, sfx: AudioNode, out: AudioNode, bank: RaceSoundBank, low: boolean) {
  const c = audioConfig;
  const gain = (to: AudioNode, value = 0): GainNode => {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  };
  const filterNode = (to: AudioNode, type: BiquadFilterType, hz: number, q = 0.7): BiquadFilterNode => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    f.connect(to);
    return f;
  };

  // ---- eco de la cripta: dos rebotes cruzados que toman todo lo de la mezcla de efectos ----
  const send = ctx.createGain();
  send.gain.value = 0;
  sfx.connect(send);
  const wet = gain(out, 1);
  for (const [time, feedback] of [[0.097, 0.42], [0.163, 0.36]]) {
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = time;
    send.connect(delay);
    const damp = filterNode(wet, 'lowpass', 2400);
    delay.connect(damp);
    const back = gain(delay, feedback);
    damp.connect(back);
  }

  // ---- avisos ----
  const limit = low ? 5 : 10;
  const live = new Set<AudioBufferSourceNode>();
  function sound(name: RaceSoundName, vol: number, side: number, at: number, to: AudioNode = sfx): void {
    if (!(vol > 0.004) || live.size >= limit) return;
    const s = ctx.createBufferSource();
    s.buffer = bank[name];
    const g = gain(to, vol);
    let p: StereoPannerNode | null = null;
    if (side && ctx.createStereoPanner) {
      p = ctx.createStereoPanner();
      p.pan.value = side;
      p.connect(g);
    }
    s.connect(p ?? g);
    live.add(s);
    s.onended = () => {
      live.delete(s);
      s.disconnect();
      p?.disconnect();
      g.disconnect();
    };
    s.start(at);
  }

  // ---- ambiente ----
  const ambience = gain(sfx, 0);
  const loop = (name: RaceSoundName, to: AudioNode): void => {
    const s = ctx.createBufferSource();
    s.buffer = bank[name];
    s.loop = true;
    s.connect(to);
    s.start();
  };
  const fireNode = gain(ambience, 0);
  loop('fire', filterNode(fireNode, 'lowpass', 3000));
  // Viento: el mismo ruido del fuego, lento y por una banda angosta que respira.
  const windNode = gain(ambience, 1);
  const windBand = filterNode(windNode, 'bandpass', 420, 2.5);
  const wind = ctx.createBufferSource();
  wind.buffer = bank.fire;
  wind.loop = true;
  wind.playbackRate.value = 0.31;
  wind.connect(windBand);
  wind.start();
  const lfo = (to: AudioParam, hz: number, depth: number): void => {
    const o = ctx.createOscillator();
    o.frequency.value = hz;
    const g = ctx.createGain();
    g.gain.value = depth;
    o.connect(g);
    g.connect(to);
    o.start();
  };
  lfo(windBand.frequency, 0.07, 140);
  lfo(windNode.gain, 0.11, 0.35);

  // Olas: el mismo ruido, grave y con un vaivén lento.
  const seaNode = gain(ambience, 0);
  const swell = gain(seaNode, 0.6);
  const sea = ctx.createBufferSource();
  sea.buffer = bank.fire;
  sea.loop = true;
  sea.playbackRate.value = 0.62;
  sea.connect(filterNode(swell, 'lowpass', 900));
  sea.start();
  lfo(swell.gain, 0.13, 0.4);
  // Isla Volcán: agua que corre, lava que gruñe y burbujea.
  const noise = (to: AudioNode, rate: number): void => {
    const s = ctx.createBufferSource();
    s.buffer = bank.fire;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(to);
    s.start();
  };
  const riverNode = gain(ambience, 0);
  noise(filterNode(riverNode, 'lowpass', 2600), 1.6);
  noise(filterNode(riverNode, 'bandpass', 700, 0.8), 0.8);
  const lavaNode = gain(ambience, 0);
  const boil = gain(lavaNode, 0.7);
  noise(filterNode(boil, 'lowpass', 190), 0.42);
  lfo(boil.gain, 0.37, 0.3);
  noise(filterNode(gain(lavaNode, 0.25), 'bandpass', 520, 3), 0.55);
  let heard: Zone | null = null;

  let cathedral = false;
  let beach = false;
  let inCrypt = false;
  let ambient = 0;
  let nextBell = 0;
  let bells = 0;

  return {
    // Aviso de Carrera. Devuelve si la música tiene que agacharse.
    event(e: RaceEvent, ear: Listener, at = ctx.currentTime): boolean {
      if (e.kind === 'finish') return false; // el remate lo toca la música
      const look = (beach && BEACH[e.kind]) || LOOKS[e.kind];
      let vol = look.vol * c.cues;
      let side = 0;
      if (!e.own) {
        const dx = e.x - ear.x;
        const dz = e.z - ear.z;
        const r = Math.max(1, Math.hypot(dx, e.y - ear.y, dz));
        vol *= c.cuesRival * Math.max(0, 1 - r / RANGE) ** 1.5;
        side = Math.max(-0.85, Math.min(0.85, ((dz * Math.sin(ear.heading) - dx * Math.cos(ear.heading)) / r) * 0.9));
      }
      sound(look.sound, vol, side, at);
      return look.duck && e.own;
    },
    // Dónde se corre: campanas y eco solo en la catedral; olas y gaviotas, en la playa.
    place(where: Place, crypt: boolean, at = ctx.currentTime): void {
      if (c.ambience !== ambient) ambience.gain.setTargetAtTime((ambient = c.ambience), at, 0.4);
      if ((where === 'beach') !== beach) {
        beach = where === 'beach';
        seaNode.gain.setTargetAtTime(beach ? 1.1 : 0, at, 0.4);
        nextBell = at + 3;
      }
      if ((where === 'cathedral') !== cathedral) {
        cathedral = where === 'cathedral';
        fireNode.gain.setTargetAtTime(cathedral ? 0.8 : 0, at, 0.4);
        nextBell = at + 6;
      }
      const echo = crypt && cathedral;
      if (echo !== inCrypt) {
        inCrypt = echo;
        send.gain.setTargetAtTime(echo ? c.echo : 0, at, echo ? 0.25 : 0.4);
      }
    },
    // Mezcla por zona de la isla; `null` en las demás Pistas.
    zone(z: Zone | null, at = ctx.currentTime): void {
      if (!z && !heard) return;
      const now = z ?? { river: 0, lava: 0, cave: 0, sea: 0 };
      const was = heard;
      if (was && z && Math.abs(now.river - was.river) + Math.abs(now.lava - was.lava) + Math.abs(now.cave - was.cave) < 0.03) return;
      heard = z ? { ...z } : null;
      riverNode.gain.setTargetAtTime(now.river * 2.2, at, 0.25);
      lavaNode.gain.setTargetAtTime(now.lava * 5, at, 0.4);
      if (z) seaNode.gain.setTargetAtTime(1.1 * (1 - 0.8 * Math.max(z.cave, z.lava)), at, 0.4);
      if (!inCrypt) send.gain.setTargetAtTime(c.echo * 0.8 * now.cave, at, 0.3);
    },
    // Campana lejana (o gaviota) cada tanto.
    pump(until: number): void {
      if (!(cathedral || beach) || !ambient) return;
      if (nextBell < ctx.currentTime - 1) nextBell = ctx.currentTime + 4;
      while (nextBell < until) {
        sound(beach ? 'gull' : 'farBell', c.farBell * (beach ? 0.35 : 1), bells % 2 ? 0.6 : -0.5, nextBell, ambience);
        nextBell += 9 + ((++bells * 0.618) % 1) * 9;
      }
    },
    // Carrera nueva o salida: nada queda sonando.
    stop(): void {
      for (const s of live) s.stop();
      inCrypt = false;
      send.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      nextBell = ctx.currentTime + 6;
    },
  };
}
export type Stage = ReturnType<typeof createStage>;
