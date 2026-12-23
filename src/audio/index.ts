// Audio del juego (S-01 y S-02): un solo AudioContext, creado con el primer toque, clic o tecla. Decide cuándo se oye algo y
// guarda el volumen y el silencio. Si Web Audio falta o falla, el juego sigue igual, mudo.
import type { KartFrame } from '../render/scene';
import { quality } from '../render/quality';
import { createDriveMix } from './mix';
import type { DriveMix } from './mix';
import { prepareNextSound } from './synth';
import { createMusic } from './music';
import type { Music } from './music';
import { createStage } from './stage';
import isla from '../tracks/isla-mundo.json';
import type { Place, Zone } from './stage';
import type { Stage } from './stage';
import { createRaceEvents } from './race-events';
import type { RaceInput } from './race-events';
import { createRaceSoundBank, prepareNextRaceSound } from './race-synth';
import { getTrack, trackRegistry } from '../tracks';
import { createBoxes } from '../sim/items';
import type { ItemObject } from '../sim/items';
import type { Race } from '../sim/race';

const VOLUME_KEY = 'loop.volume';
const MUSIC_KEY = 'loop.musicVolume';
const DEFAULT_MUSIC = 0.8;
const PUMP_MS = 60; // cada cuánto se agenda la música
const AHEAD = 0.3; // s de anticipación
const MUTED_KEY = 'loop.muted';
const DEFAULT_VOLUME = 0.8;
const SUSPEND_MS = 250; // el contexto se duerme cuando la rampa de silencio ya terminó
const PREPARE_MS = 40; // entre un sonido y el siguiente, al cargar la página
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, v: string): void => {
  try {
    localStorage.setItem(key, v);
  } catch {
    // Sin almacenamiento: vale hasta recargar.
  }
};
const loudness = (v: number): number => v * v; // el oído no es lineal
const storedVolume = (key: string, fallback: number): number => {
  const v = parseFloat(read(key) ?? '');
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
};

// Lo que el audio de Carrera lee además de los karts.
export interface RaceView {
  race: Race;
  raceTime: number;
  item: RaceInput['item'];
  boxes: readonly boolean[];
  objects: readonly ItemObject[];
  trackId: string;
}

// Pista como la ve el audio: Cajas, y dónde están la catedral y la cripta (datos de la Pista, sin tocarlos).
function audioTrack(id: string) {
  const track = getTrack(id);
  const data = trackRegistry[id] as unknown as { world?: string; length?: number; tunnels?: { id: string; from: number; to: number }[] } | undefined;
  const crypt = data?.tunnels?.find((x) => x.id === 'cripta');
  const scale = data?.length ? track.length / data.length : 1;
  return {
    id,
    boxSpots: createBoxes(track),
    hazards: track.hazards,
    place: (data?.world === 'catedral-de-chatarra' ? 'cathedral' : id === 'bahia-coral' || id === 'isla-viaje' ? 'beach' : 'other') as Place,
    // Isla Volcán: qué se oye donde está el kart.
    zone(f: KartFrame): Zone | null {
      if (id !== 'isla-viaje') return null;
      const br = track.branches[f.branch] ?? track.branches[0];
      const s = br.samples[f.hint]?.s ?? 0;
      const near = (from: number, to: number, fade: number): number => Math.max(0, Math.min(1, (s - from) / fade + 1, (to - s) / fade + 1));
      const main = f.branch === 0;
      const lava = Math.max(0, Math.min(1, 2.2 - Math.hypot(f.x - isla.volcan[0], f.z - isla.volcan[1]) / 50));
      return {
        river: main ? Math.max(near(isla.river[0], isla.lip, 25), 0.8 * near(isla.lip, isla.lip + 40, 50)) : br.id === 'copas' ? 0.5 : 0,
        lava,
        cave: main ? near(isla.lip + 70, isla.lip + 225, 20) : br.id === 'grieta' ? near(120, 300, 15) : 0,
        sea: br.id === 'mar' && f.y < isla.water - 2.5 ? 1 : 0,
      };
    },
    inCrypt(f: KartFrame): boolean {
      const s = f.branch === 0 ? track.samples[f.hint]?.s : undefined;
      return !!crypt && s !== undefined && s >= crypt.from * scale && s <= crypt.to * scale;
    },
  };
}

function createGameAudio() {
  let ctx: AudioContext | null = null;
  let mix: DriveMix | null = null;
  let failed = false;
  let racing = false; // hay una Carrera a la vista (sin pantalla de carga)
  let open = false; // la compuerta deja pasar
  let sleep = 0;
  let volume = storedVolume(VOLUME_KEY, DEFAULT_VOLUME);
  let musicVolume = storedVolume(MUSIC_KEY, DEFAULT_MUSIC);
  let music: Music | null = null;
  let stage: Stage | null = null;
  const events = createRaceEvents();
  let where: ReturnType<typeof audioTrack> | null = null;
  let muted = read(MUTED_KEY) === '1';
  const listeners: (() => void)[] = [];

  const attempt = (f: () => void): void => {
    if (failed) return;
    try {
      f();
    } catch (e) {
      failed = true;
      console.warn('audio off', e);
      void ctx?.close().catch(() => {});
    }
  };
  const sleepSoon = (): void => {
    window.clearTimeout(sleep);
    sleep = window.setTimeout(() => {
      if (open) return;
      claimSession(false);
      void ctx?.suspend().catch(() => {});
    }, SUSPEND_MS);
  };

  // En iPhone, sin esto el modo silencio del teléfono calla el juego aunque el volumen esté alto. Con el juego callado se
  // devuelve, para no cortar la música de otra app.
  const claimSession = (on: boolean): void => {
    const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (s) s.type = on ? 'playback' : 'ambient';
  };

  const sync = (): void =>
    attempt(() => {
      if (!ctx || !mix) return;
      const want = racing && !muted && volume > 0 && !document.hidden;
      if (want && !open) claimSession(true);
      if (want && ctx.state !== 'running') void ctx.resume().catch(() => {});
      if (want === open) return;
      open = want;
      if (want) mix.reset(); // lo que pasó en silencio no suena ahora
      else sleepSoon();
      mix.setGate(want);
    });

  // Los navegadores solo dejan sonar después de un gesto (y iOS puede volver a pedirlo): se escuchan siempre.
  const unlock = (): void => {
    attempt(() => {
      // El principio de un toque todavía no habilita el audio; sí cuando se levanta el dedo.
      if (ctx || navigator.userActivation?.isActive === false) return;
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) {
        failed = true;
        return;
      }
      ctx = new Ctor({ latencyHint: 'interactive' });
      const low = quality.level === 'low';
      mix = createDriveMix(ctx, low ? 2 : 4, loudness(volume));
      const bank = createRaceSoundBank(ctx);
      music = createMusic(ctx, mix.input, bank, low, loudness(musicVolume));
      stage = createStage(ctx, mix.sfx, mix.input, bank, low);
      window.setInterval(pump, PUMP_MS);
      void ctx.resume().catch(() => {});
      sleepSoon();
    });
    sync();
  };
  const prepare = (): void => attempt(() => void ((prepareNextSound() || prepareNextRaceSound()) && window.setTimeout(prepare, PREPARE_MS)));
  // La música y las campanas se agendan por reloj propio, no por frames. Con el audio callado el reloj del contexto
  // se detiene, así que retoman donde estaban.
  const pump = (): void =>
    attempt(() => {
      if (!open || !ctx || ctx.state !== 'running') return;
      music?.pump(ctx.currentTime + AHEAD);
      stage?.pump(ctx.currentTime + AHEAD);
    });
  const silenceRace = (): void => {
    events.reset();
    attempt(() => {
      music?.stop();
      stage?.stop();
    });
  };
  // Avisos, música y ambiente, a partir de lo que se ve.
  function raceFrame(frames: readonly KartFrame[], focus: number, dt: number, view: RaceView): void {
    const me = frames[focus];
    if (!me || !music || !stage) return;
    if (where?.id !== view.trackId) where = audioTrack(view.trackId);
    const cue = events.update(
      {
        phase: view.race.phase,
        countdownLeft: view.race.countdownLeft,
        raceTime: view.raceTime,
        racers: view.race.racers,
        focus,
        item: view.item,
        boxes: view.boxes,
        boxSpots: where.boxSpots,
        hazards: where.hazards,
        objects: view.objects,
        karts: frames,
      },
      dt,
      (e) => {
        if (!open) return;
        if (e.kind === 'finish') music!.finish(e.n <= 3);
        else if (stage!.event(e, me)) music!.duck();
        if (e.kind === 'lastLap') music!.lastLapHit();
      },
    );
    music.setCue(cue);
    stage.place(where.place, where.inCrypt(me));
    const zone = where.zone(me);
    stage.zone(zone);
    mix?.setMuffled((zone?.sea ?? 0) > 0);
    music.setSunny(where.place === 'beach');
  }
  window.setTimeout(prepare, PREPARE_MS);
  for (const g of GESTURES) window.addEventListener(g, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', sync);

  const changed = (): void => {
    sync();
    listeners.forEach((f) => f());
  };

  return {
    get volume(): number {
      return volume;
    },
    get muted(): boolean {
      return muted;
    },
    get musicVolume(): number {
      return musicVolume;
    },
    setMusicVolume(v: number): void {
      musicVolume = Math.max(0, Math.min(1, v));
      write(MUSIC_KEY, String(musicVolume));
      attempt(() => music?.setVolume(loudness(musicVolume)));
    },
    setVolume(v: number): void {
      volume = Math.max(0, Math.min(1, v));
      muted = volume === 0; // mover el volumen vuelve a encender el sonido
      write(VOLUME_KEY, String(volume));
      write(MUTED_KEY, muted ? '1' : '0');
      attempt(() => mix?.setVolume(loudness(volume)));
      changed();
    },
    toggleMuted(): void {
      if (muted && volume === 0) {
        this.setVolume(DEFAULT_VOLUME);
        return;
      }
      muted = !muted;
      write(MUTED_KEY, muted ? '1' : '0');
      changed();
    },
    onChange(f: () => void): void {
      listeners.push(f);
    },
    // Una vez por frame. `audible`: la Carrera se ve (no la tapa la pantalla de carga).
    frame(frames: readonly KartFrame[] | null, focus: number, dt: number, audible: boolean, view?: RaceView): void {
      if (racing !== audible) {
        racing = audible;
        sync();
      }
      if (open && frames) attempt(() => mix?.update(frames, focus, dt));
      if (racing && frames && view) attempt(() => raceFrame(frames, focus, dt, view));
    },
    // Carrera nueva: los karts saltan a la parrilla.
    restart(): void {
      attempt(() => mix?.reset());
      silenceRace();
    },
    // Se salió de la Carrera.
    stop(): void {
      racing = false;
      sync();
      silenceRace();
    },
  };
}

export const gameAudio = createGameAudio();
export type GameAudio = typeof gameAudio;
