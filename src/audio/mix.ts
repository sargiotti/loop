// Mezcla de S-01: un grafo fijo de Web Audio (capas del kart propio y voces de los más cercanos) que se mueve con los
// KartFrame. Recibe cualquier BaseAudioContext: el juego y la medición sin tiempo real usan exactamente lo mismo.
import type { KartFrame } from '../render/scene';
import { kartConfig } from '../sim/kartConfig';
import { audioConfig } from './audio-config';
import { createKartTracker } from './drive-logic';
import type { DriveEvent, KartTracker } from './drive-logic';
import { createSoundBank, ENGINE_BASE_HZ } from './synth';
import type { SoundName } from './synth';

const SOUND_SPEED = 343; // m/s
const DOPPLER_MAX = 0.12; // cambio de tono máximo
const SWAP_FADE = 0.12; // s de silencio de una voz antes de pasar a otro kart
const KART_BESIDE = 3.5; // m entre centros: más cerca, el golpe es entre karts
const EAR_BACK = 3; // m detrás del kart propio: desde donde se escucha
const CRUISE = 28; // m/s
const SHIFT_CUT = 0.07; // s que el motor afloja al subir de marcha
const LEVEL_SOUND: SoundName[] = ['level1', 'level2', 'level3'];

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

// Parámetro que persigue un valor con setTargetAtTime; si casi no cambió no agenda nada.
class Knob {
  private last = NaN;
  private readonly p: AudioParam;
  private readonly tau: number;
  constructor(p: AudioParam, tau: number, start = 0) {
    this.p = p;
    this.tau = tau;
    p.value = start;
  }
  to(v: number, t: number, tau = this.tau): void {
    if (!Number.isFinite(v) || v === this.last) return;
    if (v !== 0 && Math.abs(v - this.last) < Math.max(3e-4, Math.abs(v) * 0.003)) return;
    this.last = v;
    this.p.setTargetAtTime(v, t, tau);
  }
}

interface Voice {
  kart: number; // -1 = libre
  freeAt: number; // desde cuándo puede tomar otro kart
  gain: number; // 0..1 por distancia, en este frame
  side: number; // -1..1
  dist: Knob;
  pan: Knob | null;
  engine: Knob;
  low: Knob;
  rate: Knob;
  squeal: Knob;
  squealRate: Knob;
}

export interface DriveMix {
  update(frames: readonly KartFrame[], focus: number, dt: number): void;
  reset(): void; // Carrera nueva, otra Pista o vuelta del silencio: sin eventos falsos
  setVolume(v: number): void; // 0..1
  setGate(open: boolean): void;
  setMuffled(on: boolean): void; // deja pasar o calla todo, con rampa corta
  readonly sfx: AudioNode; // mezcla de efectos: acá entran los avisos y de acá toma el eco (S-02)
  readonly input: AudioNode; // entrada del limitador: la música
}

export function createDriveMix(ctx: BaseAudioContext, rivalCount: number, volume = 1): DriveMix {
  const c = audioConfig;
  const bank = createSoundBank(ctx);

  // ---- piezas del grafo (cada una se conecta a la que sigue) ----
  const gain = (to: AudioNode, value = 0): GainNode => {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  };
  const biquad = (to: AudioNode, type: BiquadFilterType, hz: number, q = 0.7): BiquadFilterNode => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    f.connect(to);
    return f;
  };
  const loop = (name: SoundName, offset: number, ...to: AudioNode[]): AudioBufferSourceNode => {
    const s = ctx.createBufferSource();
    s.buffer = bank[name];
    s.loop = true;
    to.forEach((n) => s.connect(n));
    s.start(0, offset * bank[name].duration);
    return s;
  };
  const panner = (to: AudioNode): { node: AudioNode; pan: AudioParam | null } => {
    if (!ctx.createStereoPanner) return { node: gain(to, 1), pan: null }; // navegadores viejos: sin paneo
    const p = ctx.createStereoPanner();
    p.connect(to);
    return { node: p, pan: p.pan };
  };

  // ---- salida: mezcla -> limitador -> tope blando (nunca llega a 1) -> volumen -> compuerta ----
  const gateNode = gain(ctx.destination);
  const gate = new Knob(gateNode.gain, 0.03);
  // Bajo el mar (Isla Volcán) todo se oye apagado; afuera el filtro queda abierto.
  const water = ctx.createBiquadFilter();
  water.type = 'lowpass';
  water.frequency.value = 20000;
  water.Q.value = 0.5;
  water.connect(gateNode);
  let muffled = false;
  const masterNode = gain(water, volume);
  const master = new Knob(masterNode.gain, 0.03, volume);
  const ceiling = ctx.createWaveShaper();
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    const x = i / 512 - 1;
    const a = Math.abs(x);
    curve[i] = a < 0.7 ? x : Math.sign(x) * (0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25));
  }
  ceiling.curve = curve;
  ceiling.connect(masterNode);
  const LIMIT_DB = 5;
  const LIMIT_RATIO = 14;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -LIMIT_DB;
  limiter.knee.value = 3;
  limiter.ratio.value = LIMIT_RATIO;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.16;
  // El nodo se sube solo el nivel (0,6 de lo que reduciría a 0 dB): se le deshace.
  limiter.connect(gain(ceiling, 10 ** ((-0.6 * LIMIT_DB * (1 - 1 / LIMIT_RATIO)) / 20)));
  const bus = gain(limiter, 1.7);

  // ---- kart propio ----
  const ownBus = gain(bus, 1);
  const engNode = gain(ownBus);
  const engLow = biquad(engNode, 'lowpass', 700, 0.8);
  const engBody = biquad(engLow, 'peaking', 330, 1.1);
  engBody.gain.value = 5;
  const engOnNode = gain(engBody);
  const engOffNode = gain(engBody);
  const engOnSrc = loop('engineOn', 0, engOnNode);
  const engOffSrc = loop('engineOff', 0.3, engOffNode);
  const roadNode = gain(ownBus);
  const roadLow = biquad(roadNode, 'lowpass', 400, 0.5);
  const jetNode = gain(ownBus);
  const jetBand = biquad(jetNode, 'bandpass', 900, 0.7);
  const roarNode = gain(ownBus);
  const windNode = gain(ownBus);
  const windBand = biquad(windNode, 'bandpass', 620, 0.8);
  loop('noise', 0, roadLow, jetBand, windBand, biquad(roarNode, 'lowpass', 190, 0.9));
  const gravelNode = gain(ownBus);
  const gravelSrc = loop('gravel', 0, gravelNode);
  const squealNode = gain(ownBus);
  const squealSrc = loop('squeal', 0, squealNode);
  const scrapeNode = gain(ownBus);
  const scrapeSrc = loop('scrape', 0, scrapeNode);
  const idleRate = c.idleHz / ENGINE_BASE_HZ;
  const k = {
    bus: new Knob(ownBus.gain, 0.02, 1),
    engine: new Knob(engNode.gain, 0.05),
    engOn: new Knob(engOnNode.gain, 0.05),
    engOff: new Knob(engOffNode.gain, 0.05),
    engOnRate: new Knob(engOnSrc.playbackRate, 0.05, idleRate),
    engOffRate: new Knob(engOffSrc.playbackRate, 0.05, idleRate),
    engLow: new Knob(engLow.frequency, 0.05, 700),
    road: new Knob(roadNode.gain, 0.06),
    roadLow: new Knob(roadLow.frequency, 0.1, 400),
    gravel: new Knob(gravelNode.gain, 0.05),
    gravelRate: new Knob(gravelSrc.playbackRate, 0.1, 1),
    jet: new Knob(jetNode.gain, 0.08),
    jetBand: new Knob(jetBand.frequency, 0.12, 900),
    roar: new Knob(roarNode.gain, 0.1),
    wind: new Knob(windNode.gain, 0.12),
    windBand: new Knob(windBand.frequency, 0.15, 620),
    squeal: new Knob(squealNode.gain, 0.04),
    squealRate: new Knob(squealSrc.playbackRate, 0.05, 1),
    scrape: new Knob(scrapeNode.gain, 0.03),
    scrapeRate: new Knob(scrapeSrc.playbackRate, 0.05, 1),
  };

  // ---- otros karts ----
  const voices: Voice[] = Array.from({ length: rivalCount }, (_, i) => {
    const pan = panner(bus);
    const dist = gain(pan.node);
    const eNode = gain(dist);
    const low = biquad(eNode, 'lowpass', 900, 0.7);
    const eSrc = loop('engineOn', (i + 1) / (rivalCount + 1), low);
    const sNode = gain(dist);
    const sSrc = loop('squeal', (i + 0.5) / rivalCount, sNode);
    return {
      kart: -1,
      freeAt: 0,
      gain: 0,
      side: 0,
      dist: new Knob(dist.gain, 0.06),
      pan: pan.pan && new Knob(pan.pan, 0.05),
      engine: new Knob(eNode.gain, 0.06),
      low: new Knob(low.frequency, 0.08, 900),
      rate: new Knob(eSrc.playbackRate, 0.05, 1),
      squeal: new Knob(sNode.gain, 0.05),
      squealRate: new Knob(sSrc.playbackRate, 0.06, 1),
    };
  });

  // ---- sonidos sueltos: canales fijos y una fuente por evento (una AudioBufferSourceNode no se puede reusar) ----
  const channels = (n: number, to: AudioNode) =>
    Array.from({ length: n }, () => {
      const pan = panner(to);
      const g = gain(pan.node);
      return { gain: g.gain, pan: pan.pan, low: biquad(g, 'lowpass', 18000, 0.5), src: null as AudioBufferSourceNode | null, until: 0 };
    });
  type Channels = ReturnType<typeof channels>;
  const ownShots = channels(5, ownBus);
  const rivalShots = channels(Math.max(1, rivalCount), bus);
  function play(pool: Channels, name: SoundName, vol: number, rate = 1, lowHz = 18000, side = 0): void {
    if (!(vol > 0.001)) return;
    const now = ctx.currentTime;
    let ch = pool[0];
    for (const x of pool) if (x.until < ch.until) ch = x;
    let at = now;
    ch.gain.cancelScheduledValues(now);
    if (ch.until > now) {
      // Todos ocupados: el más viejo se apaga en 15 ms y recién ahí entra el nuevo.
      ch.gain.setTargetAtTime(0, now, 0.003);
      ch.src?.stop(now + 0.015);
      at = now + 0.016;
    }
    ch.gain.setValueAtTime(vol, at);
    ch.low.frequency.setValueAtTime(lowHz, at);
    ch.pan?.setValueAtTime(side, at);
    const s = ctx.createBufferSource();
    s.buffer = bank[name];
    s.playbackRate.value = rate;
    s.connect(ch.low);
    s.onended = () => s.disconnect();
    s.start(at);
    ch.src = s;
    ch.until = at + bank[name].duration / rate;
  }

  // ---- estado ----
  let trackers: KartTracker[] = [];
  let lastFocus = -1;
  let duckUntil = 0;
  let clock = 0;
  let hits = 0;
  let shiftCut = 0;
  let lastGear = 0;
  let atWall = false; // el kart cuyos eventos se están leyendo no tiene otro al lado: si golpea, es contra un muro
  let hearing: Voice | null = null; // voz del kart cuyos eventos se están leyendo
  const near: { i: number; d: number }[] = []; // karts por distancia (se reusa)
  const byDistance = (a: { d: number }, b: { d: number }): number => (a.d === b.d ? 0 : a.d - b.d);

  // `impact` no dice contra qué fue el golpe: si no hay otro kart pegado, fue un muro.
  function kartBeside(frames: readonly KartFrame[], i: number): boolean {
    const f = frames[i];
    for (let j = 0; j < frames.length; j++) {
      const o = frames[j];
      if (j !== i && Math.hypot(o.x - f.x, o.y - f.y, o.z - f.z) < KART_BESIDE) return true;
    }
    return false;
  }

  // ---- eventos ----
  function hitSound(pool: Channels, kind: DriveEvent, v: number, scale: number, side: number): void {
    if (atWall) scale *= c.wallHit;
    const vary = 1 + (((hits++ * 0.618) % 1) - 0.5) * 0.14; // dos golpes seguidos no suenan calcados
    if (kind === 'scrape') {
      play(pool, 'scrapeShot', c.scrape * (0.7 + 0.5 * clamp01(v / c.scrapeMax)) * scale, vary, 9000, side);
      return;
    }
    const h = clamp01((v - c.scrapeMax) / Math.max(1, c.hitFull - c.scrapeMax));
    play(pool, 'hit', c.hit * (0.4 + 0.6 * h) * scale, (1.2 - 0.25 * h) * vary, 1300 + 9000 * h, side);
  }
  const ownEvent = (kind: DriveEvent, v: number): void => {
    if (kind === 'level') play(ownShots, LEVEL_SOUND[Math.max(0, Math.min(2, Math.round(v) - 1))], c.chime);
    else if (kind === 'boost') play(ownShots, 'boost', c.turbo * (0.7 + 0.1 * v), 1.06 - 0.04 * v);
    else if (kind === 'nitro') play(ownShots, 'nitro', c.nitro);
    else if (kind === 'spin') play(ownShots, 'spin', c.spin);
    else if (kind === 'land') {
      const u = clamp01((v - c.landMin) / Math.max(1, c.landFull - c.landMin));
      play(ownShots, 'land', c.land * (0.3 + 0.7 * u), 1.15 - 0.2 * u, 1200 + 5000 * u);
    } else hitSound(ownShots, kind, v, 1, 0);
  };
  const rivalEvent = (kind: DriveEvent, v: number): void => {
    if (hearing && (kind === 'hit' || kind === 'scrape')) hitSound(rivalShots, kind, v, c.rivals * hearing.gain, hearing.side);
  };

  // ---- capas continuas ----
  const engineRate = (tr: KartTracker, f: KartFrame): number =>
    ((c.idleHz + (c.topHz - c.idleHz) * tr.rpm) * (f.airborne ? c.airPitch : 1) * (f.boosting ? (f.nitro ? c.nitroPitch : c.boostPitch) : 1)) / ENGINE_BASE_HZ;
  // Esfuerzo: las curvas y las subidas le bajan un poco el giro, las bajadas lo sueltan.
  const strainOf = (f: KartFrame): number =>
    f.airborne || f.respawning ? 0 : c.strain * (0.045 * Math.abs(f.steer) + Math.max(-0.05, Math.min(0.07, 0.4 * f.pitch)));
  // Chirrido 0..1: apertura del Derrape por velocidad.
  const squealOf = (f: KartFrame): number => {
    if (f.airborne || f.spinning || f.respawning) return 0;
    return clamp01(Math.abs(f.driftSlide) / Math.max(0.05, kartConfig.driftVisualAngle)) * clamp01(Math.abs(f.speed) / 20) * (f.offTrack ? 0.3 : 1);
  };

  function updateOwn(tr: KartTracker, f: KartFrame, dt: number, t: number): void {
    const v = Math.abs(f.speed);
    const vn = Math.min(1.3, v / CRUISE);
    // Motor: dos lazos (empujando y suelto) con el mismo tono; la carga los cruza y abre el filtro.
    if (tr.gear > lastGear) shiftCut = SHIFT_CUT;
    lastGear = tr.gear;
    shiftCut = Math.max(0, shiftCut - dt);
    const soft = c.cruiseSoft * tr.cruise;
    const strain = strainOf(f);
    const load = tr.load * (shiftCut > 0 ? 0.35 : 1) * (1 - 0.55 * soft * (1 - Math.min(1, Math.max(0, strain) * 9)));
    const rev = Math.min(1.25, tr.rpm);
    const wander = 1 + 0.006 * Math.sin(clock * 1.7) + 0.005 * Math.sin(clock * 4.3 + 1) + (v < 0.5 ? 0.012 * Math.sin(clock * 9) : 0) +
      tr.cruise * (0.011 * Math.sin(clock * 0.61) + 0.009 * Math.sin(clock * 0.97 + 2)) - strain;
    const rate = engineRate(tr, f) * wander;
    k.engOnRate.to(rate, t);
    k.engOffRate.to(rate, t);
    const low = 1 - Math.min(1, rev); // en ralentí el tono es tan grave que hay que subirlo para que se oiga
    k.engOn.to(Math.max(0.12 + 0.35 * low, load), t);
    k.engOff.to(1 - 0.45 * load, t);
    k.engLow.to((480 + 700 * Math.max(rev, 0.9 * low) + load * (900 + 1900 * rev)) * (1 - 0.45 * soft), t);
    k.engine.to(c.engine * (c.offLoad + (1 - c.offLoad) * load) * (1 + 1.3 * low * low) * (1 - 0.65 * soft), t);
    // Piso.
    const ground = f.airborne || f.respawning ? 0 : 1;
    k.road.to(ground * c.road * vn ** 1.5 * (f.offTrack ? 0.5 : 1) * (1 + 0.4 * soft), t); // el viento ocupa el lugar del motor
    k.roadLow.to(f.offTrack ? 260 : 350 + 1100 * vn, t);
    k.gravel.to(f.offTrack ? ground * c.gravel * Math.min(1, vn * 1.2) : 0, t);
    k.gravelRate.to(0.65 + 0.5 * vn, t);
    // Derrape.
    const sq = squealOf(f);
    k.squeal.to(c.squeal * sq, t);
    k.squealRate.to(0.86 + 0.14 * sq + 0.12 * vn, t);
    // Turbo: el soplido de salida es un evento; esto lo sostiene mientras dura.
    k.jet.to(!f.boosting ? 0 : f.nitro ? c.nitro * 0.55 : c.turbo * 0.3, t);
    k.jetBand.to(f.nitro ? 1500 : 1000, t);
    k.roar.to(f.boosting && f.nitro ? c.nitro * 0.55 : 0, t);
    const rush = f.rush;
    k.wind.to(rush ? c.wind * (0.35 * rush.level + 0.65 * rush.gust) : 0, t);
    k.windBand.to(560 + (rush ? 240 * rush.level + 620 * rush.gust : 0), t);
    // Roce sostenido.
    k.scrape.to(c.scrape * 0.8 * tr.contact * Math.min(1, v / 15), t);
    k.scrapeRate.to(0.75 + 0.35 * vn, t);
  }

  function updateRivals(frames: readonly KartFrame[], focus: number, t: number): void {
    const me = frames[focus];
    const sin = Math.sin(me.heading);
    const cos = Math.cos(me.heading);
    const earX = me.x - sin * EAR_BACK;
    const earZ = me.z - cos * EAR_BACK;
    while (near.length < frames.length) near.push({ i: 0, d: 0 });
    near.length = frames.length;
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const e = near[i];
      e.i = i;
      e.d = i === focus ? Infinity : Math.hypot(f.x - earX, f.y - me.y, f.z - earZ);
      if (e.d >= c.rivalRange) e.d = Infinity;
      // El que ya tiene voz cuenta como más cercano: dos parejos no se la sacan en cada frame.
      for (const vo of voices) if (vo.kart === i) e.d *= 0.85;
    }
    near.sort(byDistance);
    const wanted = (n: number): boolean => n < near.length && near[n].d < Infinity;

    for (const vo of voices) {
      if (vo.kart < 0) continue;
      let keep = false;
      for (let n = 0; n < voices.length && wanted(n); n++) if (near[n].i === vo.kart) keep = true;
      if (keep) continue;
      vo.kart = -1;
      vo.gain = 0;
      vo.freeAt = t + SWAP_FADE;
      vo.dist.to(0, t, 0.025);
    }
    for (let n = 0; n < voices.length && wanted(n); n++) {
      const i = near[n].i;
      let vo: Voice | null = null;
      for (const x of voices) {
        if (x.kart === i) {
          vo = x;
          break;
        }
        if (x.kart < 0 && x.freeAt <= t) vo = x;
      }
      if (!vo) continue; // las libres todavía se están callando
      vo.kart = i;
      const f = frames[i];
      const tr = trackers[i];
      const dx = f.x - earX;
      const dz = f.z - earZ;
      const r = Math.max(0.5, Math.hypot(dx, f.y - me.y, dz));
      vo.gain = clamp01(1 - r / c.rivalRange) / (1 + (r / 14) ** 1.4); // llega a 0 justo en el alcance
      vo.side = Math.max(-0.85, Math.min(0.85, ((dz * sin - dx * cos) / r) * 0.9)); // + = derecha
      vo.dist.to(c.rivals * vo.gain, t);
      vo.pan?.to(vo.side, t);
      // Doppler por velocidades y no por posiciones: un salto de lugar no lo dispara.
      const closing = -((f.vx - me.vx) * dx + (f.vz - me.vz) * dz) / r; // m/s, + = se acerca
      const dop = 1 + Math.max(-DOPPLER_MAX, Math.min(DOPPLER_MAX, (c.doppler * closing) / SOUND_SPEED));
      const tone = 1 + (((i * 0.382) % 1) - 0.5) * 0.14; // cada kart, su motor
      vo.rate.to(engineRate(tr, f) * tone * dop * (1 - strainOf(f)), t);
      vo.low.to((700 + 2200 * tr.load) * (0.45 + 0.55 * clamp01(1.3 - r / 40)), t); // lejos se oye apagado
      vo.engine.to(c.engine * (c.offLoad + (1 - c.offLoad) * tr.load) * (1 - 0.4 * c.cruiseSoft * tr.cruise), t);
      vo.squeal.to(c.squeal * squealOf(f), t);
      vo.squealRate.to(tone * dop, t);
    }
  }

  return {
    sfx: bus,
    input: limiter,
    update(frames, focus, dt): void {
      const f = frames[focus];
      if (!f) return;
      const t = ctx.currentTime;
      clock += dt;
      if (trackers.length !== frames.length) trackers = frames.map(() => createKartTracker());
      if (focus !== lastFocus) {
        // Otro kart en cámara (Espectador): pasa por un silencio corto en vez de deslizar todo de uno al otro.
        if (lastFocus >= 0) duckUntil = t + 0.12;
        lastFocus = focus;
        lastGear = trackers[focus].gear;
      }
      k.bus.to(t < duckUntil ? 0 : 1, t);
      for (let i = 0; i < frames.length; i++) {
        hearing = null;
        for (const vo of voices) if (vo.kart === i) hearing = vo;
        atWall = !kartBeside(frames, i);
        trackers[i].update(frames[i], dt, c, i === focus ? ownEvent : rivalEvent);
      }
      updateOwn(trackers[focus], f, dt, t);
      updateRivals(frames, focus, t);
    },
    reset(): void {
      for (const tr of trackers) tr.reset();
      lastFocus = -1;
    },
    setVolume(v): void {
      master.to(clamp01(v), ctx.currentTime);
    },
    setMuffled(on): void {
      if (on === muffled) return;
      muffled = on;
      water.frequency.cancelScheduledValues(ctx.currentTime);
      water.frequency.setTargetAtTime(on ? 620 : 20000, ctx.currentTime, on ? 0.12 : 0.3);
    },
    setGate(open): void {
      gate.to(open ? 1 : 0, ctx.currentTime, open ? 0.06 : 0.025);
    },
  };
}
