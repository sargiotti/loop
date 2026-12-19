import testLoop from './tracks/test-loop.json';
import { createFixedStepLoop, createSimState, restartSim, stepSim } from './sim/loop';
import { buildTrack } from './sim/track';
import { createScene } from './render/scene';
import { createKeyboard } from './input/keyboard';
import { createTuningPanel } from './ui/tuning-panel';
import { forwardSpeed } from './sim/kart';
import { kartConfig } from './sim/kartConfig';
import { t } from './ui/strings';
import { createHud } from './ui/hud';

function startGame(): void {
  const track = buildTrack(testLoop);
  const scene = createScene(document.body, track);
  const state = createSimState(track);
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
    state.input = keyboard.read();
    stepSim(state, dt);
  });
  const WHEEL_RADIUS = 0.2; // rueda trasera, m
  let wheelSpin = 0;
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
    const { kart, prevKart } = state;
    let dh = kart.heading - prevKart.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const vf = forwardSpeed(kart);
    wheelSpin += (vf / WHEEL_RADIUS) * (dt / 1000);
    scene.render(
      {
        x: prevKart.x + (kart.x - prevKart.x) * a,
        z: prevKart.z + (kart.z - prevKart.z) * a,
        heading: prevKart.heading + dh * a,
        steer: prevKart.steerSmooth + (kart.steerSmooth - prevKart.steerSmooth) * a,
        wheelSpin,
        speedRatio: Math.min(1, Math.abs(vf) / kartConfig.maxSpeed),
        drifting: kart.drifting,
        driftLevel: kart.driftLevel,
        driftSlide: prevKart.driftSlide + (kart.driftSlide - prevKart.driftSlide) * a,
        boosting: kart.boostTimeLeft > 0,
        vx: prevKart.vx + (kart.vx - prevKart.vx) * a,
        vz: prevKart.vz + (kart.vz - prevKart.vz) * a,
        speed: vf,
        yawRate: prevKart.yawRate + (kart.yawRate - prevKart.yawRate) * a,
        accelLong: kart.accelLong,
        impact: kart.impact,
        offTrack: kart.offTrack,
      },
      dt / 1000,
    );
    speedText = `${Math.round(Math.abs(vf) * 3.6)} ${t('kmh')}`;
    hud.update(state, dt / 1000);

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
} else {
  startGame();
}
