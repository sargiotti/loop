import { assignCharacters, isCharacter, myCharacter } from './characters';
import type { CharacterId } from './characters';
import { DEFAULT_TRACK, getTrack, isTrackId, tournamentTrackIds, trackLabelKey } from './tracks';
import { createFixedStepLoop, createSimState, restartSim, stepSim } from './sim/loop';
import type { SimState } from './sim/loop';
import { NO_INPUT } from './sim/kart';
import type { KartInput } from './sim/kart';
import type { ItemKind, ItemObject } from './sim/items';
import { createTournament, finishOrderOf, finishRace, nextRace } from './sim/tournament';
import type { RaceMode, Tournament } from './sim/tournament';
import type { TournamentView } from './net/protocol';
import { computePositions } from './sim/race';
import { createScene } from './render/scene';
import { createRush } from './render/rush';
import type { KartFrame } from './render/scene';
import { createInput } from './input';
import { touchEnabled } from './input/touch';
import { buildKartFrame } from './render/kart-frame';
import { botLabel, botName, onLangChange, t } from './ui/strings';
import { ITEM_KINDS } from './sim/items';
import { botConfig } from './sim/bot';
import { createHud } from './ui/hud';
import type { HudView } from './ui/hud';
import { createLoadingScreen } from './ui/loading';
import { createSoundControl } from './ui/sound-control';
import { gameAudio } from './audio';
import { showLobby } from './ui/lobby';
import type { BotChoice, LobbyHandlers } from './ui/lobby';
import { createSettings } from './ui/settings';
import type { Settings } from './ui/settings';
import { iconButton, installTheme, onBack } from './ui/theme';
import { createPause } from './ui/pause';
import { forgetGame } from './last-game';
import type { PauseMenu } from './ui/pause';
import { createHostSession } from './net/host-session';
import { createClientSession, kartStateFromSnap } from './net/client-session';

const params = new URLSearchParams(location.search);
const trackParam = params.get('track');
const urlTrack = isTrackId(trackParam) ? trackParam : null;

const tourView = (t: Tournament | null): TournamentView | null =>
  t ? { race: t.raceIndex + 1, total: t.tracks.length, points: t.points, gained: t.gained, lastOrder: t.lastOrder, done: t.done } : null;
const WHEEL_RADIUS = 0.2; // rueda trasera, m

// Lo que el motor necesita de cada modo (práctica, Anfitrión, Invitado/Espectador).
interface Source {
  // En red, la sesión decide la largada y su reloj corre siempre. Sin `sync` (práctica) no se avanza hasta que se va la pantalla.
  sync?: {
    loaded(): void; // la escena está lista (se llama en cada frame)
    waiting(): { names: string[]; seconds: number | null } | null; // Jugadores que faltan; null: ya se larga
  };
  advance(frameMs: number): void;
  frames(): KartFrame[] | null; // null: todavía no hay nada que dibujar
  hud(): HudView;
  focus(): number;
  characters: readonly CharacterId[]; // Personaje de cada kart
  trackId(): string; // Pista de la Carrera en curso (cambia entre Carreras de un Torneo)
  boxes(): boolean[]; // cajas activas
  objects(): ItemObject[]; // Tuercas y manchas
  menu: PauseMenu; // qué ofrece la pausa; sin `sync` además congela la Carrera
  restart?(): void; // tecla R, con la Carrera terminada
  dispose(): void;
}

function simFrames(sim: SimState, a: number): KartFrame[] {
  return sim.karts.map((kart, i) => buildKartFrame(kart, sim.prevKarts[i], a, 0, sim.track, sim.kartItems[i]?.item ?? null));
}

const boxesOf = (sim: SimState): boolean[] => sim.boxes.map((b) => b.cooldown <= 0);
const itemView = (sim: SimState, i: number): { item: ItemKind | null; roll: number } | undefined =>
  sim.kartItems[i] ? { item: sim.kartItems[i].item, roll: sim.kartItems[i].roll } : undefined;

// Lo que muestra la pantalla de carga de lo que espera la sesión (sin el Jugador de esta pantalla).
const waitView = (w: { slots: number[]; left: number | null } | null, names: string[], self: number) =>
  w && { names: w.slots.filter((i) => i !== self).map((i) => names[i]), seconds: w.left === null ? null : Math.ceil(w.left / 1000) };

installTheme();

function toStart(): void {
  forgetGame();
  location.href = location.pathname;
}

let settings: Settings | null = null;
const getSettings = (): Settings => (settings ??= createSettings(document.body, gameAudio));

// Botón de sonido: del lobby a la Carrera y de vuelta. Las herramientas (`?kart`, `?nettest`) no lo llevan.
const soundControl = params.has('kart') || params.has('nettest') ? null : createSoundControl(document.body, gameAudio);

// Motor único: escena, HUD, teclado y bucle de frames. Se crea al primer uso y se reutiliza entre Carreras.
let engine: ReturnType<typeof createEngine> | null = null;
function createEngine(firstTrack: string) {
  let sceneTrack = firstTrack;
  const scene = createScene(document.body, firstTrack, getTrack(firstTrack));
  const rush = createRush();
  const input = createInput(document.body);
  // Panel de manejo: en DEV (cerrado) o con `?tune`; en celular no se monta.
  if (!touchEnabled() && (import.meta.env.DEV || params.has('tune'))) {
    void import('./ui/tuning-panel').then((m) => m.createTuningPanel(params.has('tune')));
  }
  let rollClock = 0;
  const hud = createHud(document.body);
  const measuring = import.meta.env.DEV || params.has('perf'); // FPS y ping a la vista
  const loading = createLoadingScreen(document.body);

  let source: Source | null = null;
  let wheelSpins: number[] = [];
  let last = 0;
  let frames = 0;
  let fpsWindow = 0;
  let fpsText = '';
  let raf = 0;
  let lastPhase = '';
  let drawn = false; // la escena ya recibió los karts de esta Carrera
  let stale = false; // en pausa cambió el tamaño de la ventana: hay que volver a dibujar
  let dropBack: (() => void) | null = null;

  // Pausa. En práctica congela la Carrera y calla el audio; en una Sala todo sigue y el kart queda sin controles.
  const pause = createPause(document.body, getSettings(), (open) => {
    pauseButton.style.display = open ? 'none' : '';
    if (!open) return;
    input.touch.setGameActive(false);
    if (!source?.sync) gameAudio.frame(null, 0, 0, false);
  });
  const openPause = (): void => {
    if (source && !loading.covering && lastPhase !== 'finished') pause.open(source.menu);
  };
  const pauseButton = iconButton('pause', t('pause'), openPause);
  pauseButton.classList.add('pause-btn');
  pauseButton.style.display = 'none';
  document.body.appendChild(pauseButton);
  onLangChange(() => {
    pauseButton.title = t('pause');
    pauseButton.setAttribute('aria-label', t('pause'));
  });
  window.addEventListener('resize', () => (stale = true));

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyR' && !e.repeat) source?.restart?.();
    if (e.code === 'KeyP' && !e.repeat && source) {
      if (pause.isOpen) pause.close();
      else openPause();
    }
  });

  function frame(now: number): void {
    if (!source) return;
    const dt = now - last;
    last = now;
    if (pause.isOpen && !source.sync && !stale) {
      raf = requestAnimationFrame(frame); // congelada: queda en pantalla lo último que se dibujó
      return;
    }
    const frozen = pause.isOpen && !source.sync;
    stale = false;
    const tid = source.trackId();
    if (tid !== sceneTrack) {
      sceneTrack = tid;
      scene.setTrack(tid, getTrack(tid));
    }
    const ready = drawn && scene.ready();
    if (ready) source.sync?.loaded();
    loading.update({ trackKey: trackLabelKey(tid), progress: scene.progress(), ready, waiting: source.sync?.waiting() ?? null }, now);
    if (source.sync || (!loading.covering && !frozen)) source.advance(dt);
    const fr = source.frames();
    if (fr) {
      fr.forEach((f, i) => {
        wheelSpins[i] = (wheelSpins[i] ?? 0) + (f.speed / WHEEL_RADIUS) * (dt / 1000);
        f.wheelSpin = wheelSpins[i];
      });
      const focus = source.focus();
      const view = source.hud();
      if (view.race.phase === 'countdown' && lastPhase !== 'countdown') {
        scene.restart(); // Carrera nueva, también en la misma Pista
        gameAudio.restart();
      }
      lastPhase = view.race.phase;
      if (lastPhase === 'finished') pause.close();
      const boxes = source.boxes();
      const objects = source.objects();
      if (fr[focus]) fr[focus].rush = rush.update(fr[focus], dt / 1000);
      scene.render(fr, focus, dt / 1000, boxes, objects, view.raceTime);
      drawn = true;
      const ping = view.pingMs == null ? '' : ` · ${view.pingMs} ${t('ping')}`;
      hud.update(view, dt / 1000, fr, getTrack(tid), measuring ? fpsText + ping : '', tid);
      gameAudio.frame(fr, focus, dt / 1000, !loading.covering && !frozen, { race: view.race, raceTime: view.raceTime, item: view.item, boxes, objects, trackId: tid });
      input.touch.setGameActive(!loading.covering && view.race.phase !== 'finished' && !pause.isOpen && !view.spectator);
      rollClock += dt / 1000;
      const it = view.item;
      const rolling = !!it && it.roll > 0;
      input.touch.setItem(rolling ? ITEM_KINDS[Math.floor(rollClock * 12) % ITEM_KINDS.length] : (it?.item ?? null), !!it?.item && !rolling);
    }
    frames++;
    fpsWindow += dt;
    if (fpsWindow >= 500) {
      fpsText = `${Math.round((frames * 1000) / fpsWindow)} ${t('fps')}`;
      frames = 0;
      fpsWindow = 0;
    }
    raf = requestAnimationFrame(frame);
  }

  return {
    // Controles del Jugador: sueltos mientras la pantalla de carga tapa el juego o está abierta la pausa.
    readInput: (): KartInput => (loading.covering || pause.isOpen ? { ...NO_INPUT } : input.read()),
    hud,
    run(s: Source): void {
      this.stop();
      source = s;
      scene.setCharacters(s.characters);
      dropBack = onBack(openPause);
      pauseButton.style.display = '';
      document.documentElement.classList.add('racing');
      input.touch.setRaceOpen(true);
      soundControl?.setPlace('race');
      input.touch.requestFullscreen();
      wheelSpins = [];
      lastPhase = '';
      drawn = false;
      loading.show();
      hud.show();
      input.touch.setGameActive(false);
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    stop(): void {
      cancelAnimationFrame(raf);
      dropBack?.();
      dropBack = null;
      pause.close();
      pauseButton.style.display = 'none';
      hud.hide();
      source?.dispose();
      source = null;
      loading.hide();
      gameAudio.stop();
      input.touch.setGameActive(false);
      input.touch.setRaceOpen(false);
      document.documentElement.classList.remove('racing');
      soundControl?.setPlace('lobby');
    },
  };
}

// Los Bots de la práctica en curso cambian de nombre con el idioma (en una Sala los nombra el Anfitrión al largar).
let renameBots: (() => void) | null = null;
onLangChange(() => renameBots?.());

// Menús. Las URLs de depuración entran directo a la Carrera: ahí se crean recién al salir.
let lobby: ReturnType<typeof showLobby> | null = null;
function openMenu(): void {
  if (lobby) return lobby.home();
  lobby = showLobby(document.body, { onPractice: startPractice, onStartRace, onLeaveRace: () => engine?.stop(), onGames: toStart }, getSettings());
}
// Salir de una práctica, sin recargar la página.
function goToMenu(): void {
  engine?.stop();
  openMenu();
}

// Práctica: un solo navegador, sin red. `?karts=N` agrega karts quietos; `bots` agrega Bots que corren.
function startPractice(bots?: BotChoice, mode: RaceMode = 'single', trackId?: string, playerName = 'P1'): void {
  const n = Number(params.get('karts'));
  const botCount = bots ? Math.max(0, Math.min(7, bots.count)) : 0;
  const count = bots ? 1 + botCount : Number.isInteger(n) && n >= 1 && n <= 8 ? n : 1;
  if (bots) botConfig.difficulty = bots.difficulty;
  const names: string[] = [];
  const refreshNames = (): void => {
    for (let i = 0; i < count; i++) names[i] = i === 0 ? playerName : bots ? botLabel(botName(i - 1)) : `P${i + 1}`;
  };
  refreshNames();
  let tour: Tournament | null = mode === 'tournament' ? createTournament(names, tournamentTrackIds) : null;
  const firstId = tour ? tour.tracks[0] : trackId ?? urlTrack ?? DEFAULT_TRACK;
  const e = (engine ??= createEngine(firstId));
  // Depuración: `?autopilot` pone al Jugador en manos de la IA (vueltas sin teclado para medir y capturar).
  const autopilot = import.meta.env.DEV && params.has('autopilot');
  const state = createSimState(getTrack(firstId), count, 1, Array.from({ length: count }, (_, i) => (i === 0 && autopilot) || (i > 0 && i <= botCount && !!bots)));
  // Depuración (capturas): `?at=<s>` salta la cuenta regresiva y pone al primer kart en ese s de la Pista, ya en marcha.
  const at = Number(params.get('at'));
  if (import.meta.env.DEV && params.has('at') && Number.isFinite(at)) {
    const kart = state.karts[0];
    const bi = Math.max(0, state.track.branches.findIndex((b) => b.id === params.get('br'))); // `&br=<ruta>`: s de esa ruta
    const list = state.track.branches[bi].samples;
    const ai = Math.max(0, Math.min(list.length - 1, Math.round(at)));
    const sm = list[ai];
    const lat = Number(params.get('lat')) || 0; // `&lat=<m>`: corrido del eje (+ = izquierda)
    const y = sm.y - lat * Math.tan(sm.bank);
    (window as unknown as { __sim: unknown }).__sim = state;
    Object.assign(kart, { x: sm.x + sm.tz * lat, y, z: sm.z - sm.tx * lat, groundY: y, branch: bi, safeBranch: bi, trackHint: ai, safeIndex: ai, heading: Math.atan2(sm.tx, sm.tz), vx: sm.tx * 30, vz: sm.tz * 30 });
    state.race.countdownLeft = 0;
    state.race.phase = 'racing';
  }
  const restart = (): void => {
    if (state.race.phase !== 'finished') return;
    if (tour) {
      if (tour.done) tour = createTournament(names, tournamentTrackIds);
      else if (tour.gained) nextRace(tour);
    }
    restartSim(state, tour?.grid, tour ? getTrack(tour.tracks[tour.raceIndex]) : undefined);
  };
  // Desde la pausa: la misma Carrera desde la parrilla (en Torneo, sin tocar los Puntos).
  const replay = (): void => restartSim(state, tour?.grid, tour ? getTrack(tour.tracks[tour.raceIndex]) : undefined);
  e.hud.configure({ onNext: restart, onExit: goToMenu, exitKey: 'exitToMenu' });
  const loop = createFixedStepLoop((dt) => {
    state.inputs[0] = e.readInput();
    stepSim(state, dt);
    if (tour && !tour.gained && state.race.phase === 'finished') finishRace(tour, finishOrderOf(state.race));
  });
  const testChar = import.meta.env.DEV ? params.get('char') : null; // capturas: `?char=nona`
  e.run({
    characters: assignCharacters([isCharacter(testChar) ? testChar : myCharacter(), ...Array<undefined>(count - 1).fill(undefined)]),
    advance: (ms) => loop.advance(ms),
    frames: () => simFrames(state, loop.alpha()),
    hud: () => ({ race: state.race, raceTime: state.raceTime, names, focus: 0, tournament: tourView(tour), item: itemView(state, 0), spinTime: state.karts[0].spinTime }),
    focus: () => 0,
    trackId: () => (tour ? tour.tracks[tour.raceIndex] : firstId),
    boxes: () => boxesOf(state),
    objects: () => state.objects,
    menu: { onRestart: replay, onExit: goToMenu, exitKey: 'exitToMenu' },
    restart,
    dispose: () => {
      renameBots = null;
    },
  });
  renameBots = refreshNames;
}

const onStartRace: LobbyHandlers['onStartRace'] = ({ room, transport, start, bots, mode, track: pickedTrack, leave }) => {
  const firstId = room.isHost ? (mode === 'tournament' ? tournamentTrackIds[0] : pickedTrack) : start?.track ?? DEFAULT_TRACK;
  const e = (engine ??= createEngine(firstId));
  if (room.isHost) {
    const players = [...(room.state?.players ?? [])]
      .filter((p) => p.slot >= 0)
      .sort((a, b) => a.slot - b.slot)
      .map((p) => ({ id: p.id, name: p.name, character: p.character }));
    const botSlots = Array.from({ length: Math.max(0, Math.min(bots.count, 8 - players.length)) }, (_, i) => ({ id: `bot:${i}`, name: botName(i) }));
    botConfig.difficulty = bots.difficulty;
    // Los reparte el Anfitrión: todos ven a cada uno con el mismo Personaje.
    const cast = assignCharacters([...players, ...botSlots].map((s) => ('character' in s ? s.character : undefined)));
    const withCast = <T extends object>(list: T[], from: number) => list.map((s, i) => ({ ...s, character: cast[from + i] }));
    const session = createHostSession(transport, { track: getTrack(firstId), trackId: firstId, slots: withCast(players, 0), bots: withCast(botSlots, players.length), localInput: () => e.readInput(), mode });
    const names: string[] = [];
    const refreshNames = (): void => {
      session.slots.forEach((s, i) => (names[i] = s.bot ? botLabel(s.name) : s.name));
    };
    refreshNames();
    session.onBotTakeover((i) => {
      refreshNames();
      e.hud.notify(t('botTakesOver').replace('{name}', session.slots[i].name));
    });
    const restart = (): void => {
      if (session.sim.race.phase === 'finished') session.restart();
    };
    const back = (): void => room.endRace();
    e.hud.configure({ onNext: restart, onExit: back, exitKey: 'backToRoom', askExit: true });
    session.begin();
    e.run({
      characters: cast,
      sync: { loaded: () => session.loaded(), waiting: () => waitView(session.waiting(), names, session.selfIndex) },
      advance: (ms) => session.advance(ms),
      frames: () => simFrames(session.sim, session.alpha()),
      hud: () => ({
        race: session.sim.race,
        raceTime: session.sim.raceTime,
        names,
        tournament: tourView(session.tournament),
        focus: session.selfIndex,
        item: itemView(session.sim, session.selfIndex),
        spinTime: session.sim.karts[session.selfIndex]?.spinTime ?? 0,
      }),
      focus: () => session.selfIndex,
      trackId: () => session.trackId,
      boxes: () => boxesOf(session.sim),
      objects: () => session.sim.objects,
      menu: { noteKey: 'raceGoesOn', onExit: back, exitKey: 'backToRoom', askExit: true },
      restart,
      dispose: () => session.dispose(),
    });
    return;
  }
  // Invitado o Espectador
  const hostId = room.state?.hostId ?? '';
  const session = createClientSession(transport, { hostId, slots: start?.slots ?? [], start: start ?? undefined, track: getTrack });
  if (import.meta.env.DEV) (window as unknown as { __net: unknown }).__net = session; // depuración
  const names: string[] = [];
  const refreshNames = (): void => {
    session.slots.forEach((s, i) => (names[i] = s.bot ? botLabel(s.name) : s.name));
  };
  refreshNames();
  session.onBotTakeover((i) => {
    refreshNames();
    e.hud.notify(t('botTakesOver').replace('{name}', session.slots[i].name));
  });
  e.hud.configure({ onExit: leave, exitKey: 'leaveRoom' });
  const leader = (): number => {
    const v = session.view();
    if (!v) return 0;
    return v.race.racers.indexOf(computePositions(v.race.racers)[0]);
  };
  const focus = (): number => (session.selfIndex >= 0 ? session.selfIndex : leader());
  e.run({
    characters: assignCharacters(session.slots.map((s) => s.character)),
    sync: { loaded: () => session.loaded(), waiting: () => waitView(session.waiting(), names, session.selfIndex) },
    advance: (ms) => session.advance(ms, () => e.readInput()),
    frames: () => {
      const p = session.frames();
      const items = p && session.view()?.karts;
      if (p && items) return p.karts.map((k, i) => buildKartFrame(k, p.prev[i], p.alpha, 0, getTrack(session.trackId), items[i].itemRoll > 0 ? null : items[i].item));
      const v = session.view();
      if (!v) return null;
      return v.karts.map((k, i) => {
        const ks = kartStateFromSnap(k, v.accelLong[i]);
        return buildKartFrame(ks, ks, 1, 0, getTrack(session.trackId), k.itemRoll > 0 ? null : k.item);
      });
    },
    hud: () => {
      const v = session.view()!;
      const f = focus();
      return { race: v.race, raceTime: v.raceTime, names, tournament: session.tournament(), focus: f, item: { item: v.karts[f].item, roll: v.karts[f].itemRoll }, spinTime: v.karts[f].spinTime, spectator: session.selfIndex < 0, pingMs: session.pingMs };
    },
    focus,
    trackId: () => session.trackId,
    boxes: () => session.view()?.boxes ?? [],
    objects: () => session.view()?.objects ?? [],
    menu: { noteKey: session.selfIndex < 0 ? 'raceGoesOnWatch' : 'raceGoesOn', onExit: leave, exitKey: 'leaveRoom' },
    dispose: () => session.dispose(),
  });
};

if (params.has('kart')) {
  void import('./render/kart-viewer').then((m) => m.startKartViewer(document.body));
} else if (params.has('nettest')) {
  void import('./net/nettest').then((m) => m.runNetTest(params));
} else if (params.has('karts') || urlTrack) {
  startPractice(params.has('bots') ? { count: Number(params.get('bots')) || 0, difficulty: 'normal' } : undefined);
} else {
  openMenu();
}
