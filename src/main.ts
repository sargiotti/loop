import testLoop from './tracks/test-loop.json';
import { createFixedStepLoop, createSimState, restartSim, stepSim } from './sim/loop';
import { buildTrack } from './sim/track';
import { createScene } from './render/scene';
import { createKeyboard } from './input/keyboard';
import { createTuningPanel } from './ui/tuning-panel';
import { forwardSpeed } from './sim/kart';
import { buildKartFrame } from './render/kart-frame';
import { t } from './ui/strings';
import { createHud } from './ui/hud';
import { showLobby } from './ui/lobby';

// `lobbyNames`: Jugadores de la Sala (el Anfitrión corre solo, los demás quietos, hasta H3-03).
function startGame(lobbyNames?: string[]): void {
  const track = buildTrack(testLoop);
  const scene = createScene(document.body, track);
  // ?karts=N (1-8): agrega karts quietos en la parrilla para probar choques y posiciones.
  const n = Number(new URLSearchParams(location.search).get('karts'));
  const count = lobbyNames
    ? lobbyNames.length
    : Number.isInteger(n) && n >= 1 && n <= 8
      ? n
      : 1;
  const state = createSimState(track, count);
  const names = lobbyNames ?? Array.from({ length: count }, (_, i) => `P${i + 1}`);
  const keyboard = createKeyboard();
  createTuningPanel();
  const restart = (): void => {
    if (state.race.phase === 'finished') restartSim(state);
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyR') restart();
  });
  const hud = createHud(document.body, restart);
  const loop = createFixedStepLoop((dt) => {
    state.inputs[0] = keyboard.read();
    stepSim(state, dt);
  });
  const WHEEL_RADIUS = 0.2; // rueda trasera, m
  const wheelSpins: number[] = new Array(count).fill(0);
  let speedText = '';
  let fpsText = '';

  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:fixed;bottom:8px;left:8px;padding:4px 8px;border-radius:4px;' +
    'background:rgba(0,0,0,0.5);color:#fff;font:14px monospace;pointer-events:none;white-space:pre;';
  overlay.textContent = t('title');
  document.body.appendChild(overlay);

  let last = performance.now();
  let frames = 0;
  let fpsWindow = 0;

  function frame(now: number): void {
    const dt = now - last;
    last = now;

    loop.advance(dt);
    const a = loop.alpha();
    const kartFrames = state.karts.map((kart, i) => {
      wheelSpins[i] += (forwardSpeed(kart) / WHEEL_RADIUS) * (dt / 1000);
      return buildKartFrame(kart, state.prevKarts[i], a, wheelSpins[i]);
    });
    scene.render(kartFrames, 0, dt / 1000);
    speedText = `${Math.round(Math.abs(kartFrames[0].speed) * 3.6)} ${t('kmh')}`;
    hud.update({ race: state.race, raceTime: state.raceTime, names, focus: 0 }, dt / 1000);

    frames++;
    fpsWindow += dt;
    if (fpsWindow >= 500) {
      const fps = Math.round((frames * 1000) / fpsWindow);
      fpsText = `${fps} ${t('fps')}`;
      frames = 0;
      fpsWindow = 0;
    }
    overlay.textContent = `${t('title')} · ${fpsText}\n${speedText}`;

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

if (new URLSearchParams(location.search).has('kart')) {
  void import('./render/kart-viewer').then((m) => m.startKartViewer(document.body));
} else if (new URLSearchParams(location.search).has('karts')) {
  startGame();
} else {
  showLobby(document.body, {
    onPractice: () => startGame(),
    onStartRace: (names) => startGame(names),
  });
}
