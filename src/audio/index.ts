// Audio del juego (S-01): un solo AudioContext, creado con el primer toque, clic o tecla. Decide cuándo se oye algo y
// guarda el volumen y el silencio. Si Web Audio falta o falla, el juego sigue igual, mudo.
import type { KartFrame } from '../render/scene';
import { quality } from '../render/quality';
import { createDriveMix } from './mix';
import type { DriveMix } from './mix';
import { prepareNextSound } from './synth';

const VOLUME_KEY = 'loop.volume';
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

function createGameAudio() {
  let ctx: AudioContext | null = null;
  let mix: DriveMix | null = null;
  let failed = false;
  let racing = false; // hay una Carrera a la vista (sin pantalla de carga)
  let open = false; // la compuerta deja pasar
  let sleep = 0;
  const saved = parseFloat(read(VOLUME_KEY) ?? '');
  let volume = Number.isFinite(saved) ? Math.max(0, Math.min(1, saved)) : DEFAULT_VOLUME;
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
      mix = createDriveMix(ctx, quality.level === 'low' ? 2 : 4, loudness(volume));
      void ctx.resume().catch(() => {});
      sleepSoon();
    });
    sync();
  };
  const prepare = (): void => attempt(() => void (prepareNextSound() && window.setTimeout(prepare, PREPARE_MS)));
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
    frame(frames: readonly KartFrame[] | null, focus: number, dt: number, audible: boolean): void {
      if (racing !== audible) {
        racing = audible;
        sync();
      }
      if (open && frames) attempt(() => mix?.update(frames, focus, dt));
    },
    // Carrera nueva: los karts saltan a la parrilla.
    restart(): void {
      attempt(() => mix?.reset());
    },
    // Se salió de la Carrera.
    stop(): void {
      racing = false;
      sync();
    },
  };
}

export const gameAudio = createGameAudio();
export type GameAudio = typeof gameAudio;
