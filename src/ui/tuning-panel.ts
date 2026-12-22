import GUI from 'lil-gui';
import { defaultItemConfig, itemConfig } from '../sim/items';
import { defaultKartConfig, kartConfig } from '../sim/kartConfig';
import type { KartConfig } from '../sim/kartConfig';
import { t } from './strings';
import { BOT_DIFFICULTIES, botConfig } from '../sim/bot';
import { cameraConfig, defaultCameraConfig } from '../render/camera';
import { audioConfig, defaultAudioConfig } from '../audio/audio-config';
import { defaultFxConfig, fxConfig } from '../render/fx-config';
import { defaultInkConfig, inkConfig } from '../render/ink-pass';
import { defaultMotionConfig, motionConfig } from '../render/kart-motion';

const CAMERA_RANGES: Record<keyof typeof cameraConfig, [number, number, number]> = {
  back: [1.5, 10, 0.1],
  backAtMax: [0, 5, 0.1],
  up: [0.5, 5, 0.05],
  lookHeight: [0, 3, 0.05],
  posStiffness: [5, 300, 1],
  posDamping: [1, 50, 0.5],
  headingRate: [1, 30, 0.5],
  headingRateDrift: [0.5, 30, 0.5],
  fovMin: [40, 90, 1],
  fovMax: [40, 100, 1],
  fovCruise: [0.3, 1, 0.01],
  fovCurve: [0.5, 5, 0.1],
  fovRate: [0.5, 20, 0.5],
  fovBoost: [0, 20, 0.5],
  fovBoostIn: [1, 30, 0.5],
  fovBoostOut: [0.5, 20, 0.5],
  fovRush: [0, 6, 0.1],
  fovGust: [0, 8, 0.1],
  pullBack: [0, 2, 0.05],
  pullRate: [0.5, 20, 0.5],
  camRoll: [0, 8, 0.1],
  shake: [0, 4, 0.05],
  heightRate: [0.5, 30, 0.5],
  floorClearance: [0, 3, 0.1],
  landDip: [0, 0.1, 0.005],
};

const MOTION_RANGES: Record<keyof typeof motionConfig, [number, number, number]> = {
  rollMaxDeg: [0, 20, 0.5],
  pitchMaxDeg: [0, 15, 0.5],
  stiffness: [10, 400, 1],
  damping: [1, 60, 0.5],
  latAccelRef: [5, 60, 0.5],
  longAccelRef: [2, 40, 0.5],
  driftRollBoost: [0, 3, 0.05],
  bounceGain: [0, 0.05, 0.001],
  bounceMax: [0, 0.5, 0.01],
  offTrackJitter: [0, 0.1, 0.001],
  wheelTravel: [0, 0.15, 0.005],
  wheelStiffness: [100, 2000, 10],
  wheelDamping: [5, 90, 1],
  landMinImpact: [0, 10, 0.1],
  landFullImpact: [1, 15, 0.1],
  landSag: [0, 0.2, 0.005],
  landSquash: [0, 0.3, 0.01],
  landStiffness: [50, 1000, 1],
  landDamping: [2, 60, 0.5],
  shadowOpacity: [0, 1, 0.01],
  shadowSpread: [0, 1, 0.01],
  shadowFade: [0, 3, 0.05],
};

const FX_RANGES: Record<keyof typeof fxConfig, [number, number, number]> = {
  sparkRate: [0, 90, 1],
  sparkSize: [0, 0.4, 0.01],
  markOpacity: [0, 1, 0.01],
  markLife: [0, 40, 1],
  markFade: [0, 10, 0.5],
  markWidth: [0.05, 0.5, 0.01],
};

const AUDIO_RANGES: Record<keyof typeof audioConfig, [number, number, number]> = {
  engine: [0, 1, 0.01],
  road: [0, 1, 0.01],
  wind: [0, 1, 0.01],
  gravel: [0, 1, 0.01],
  squeal: [0, 1, 0.01],
  chime: [0, 1, 0.01],
  turbo: [0, 1, 0.01],
  nitro: [0, 1, 0.01],
  scrape: [0, 1, 0.01],
  wallHit: [0, 1, 0.01],
  hit: [0, 1.5, 0.01],
  land: [0, 1.5, 0.01],
  spin: [0, 1, 0.01],
  rivals: [0, 1, 0.01],
  music: [0, 1, 0.01],
  duck: [0, 1, 0.01],
  bpm: [150, 165, 1],
  lastLapBpm: [150, 180, 1],
  cues: [0, 1.5, 0.01],
  cuesRival: [0, 1, 0.01],
  ambience: [0, 0.5, 0.005],
  farBell: [0, 1, 0.01],
  echo: [0, 1, 0.01],
  idleHz: [20, 100, 1],
  topHz: [80, 300, 1],
  gear1: [3, 15, 0.5],
  gear2: [8, 25, 0.5],
  gear3: [12, 32, 0.5],
  gear4: [20, 60, 0.5],
  gearDrop: [0.3, 1, 0.01],
  gearHysteresis: [0.05, 0.5, 0.01],
  offLoad: [0, 1, 0.01],
  airPitch: [1, 1.5, 0.01],
  boostPitch: [1, 1.5, 0.01],
  nitroPitch: [1, 1.5, 0.01],
  cruiseSoft: [0, 1, 0.01],
  cruiseTime: [0.2, 6, 0.1],
  strain: [0, 3, 0.05],
  hitMin: [0.5, 5, 0.1],
  scrapeMax: [2, 15, 0.5],
  hitFull: [10, 40, 0.5],
  landMin: [0.5, 8, 0.1],
  landFull: [4, 25, 0.5],
  rivalRange: [10, 150, 1],
  doppler: [0, 2, 0.05],
};

type ScalarKey = Exclude<keyof KartConfig, 'driftLevels' | 'boostTime'>;
const DRIFT_KEYS: ScalarKey[] = [
  'driftMinSpeed',
  'driftMinSpeedOffTrack',
  'driftTurnMax',
  'driftTurnMin',
  'driftVisualAngle',
  'driftGrip',
  'driftDrag',
  'boostSpeed',
  'boostAccel',
];
const TRACK3D_KEYS: ScalarKey[] = ['gravity', 'slopeFactor', 'bankGrip', 'airSteer', 'landBoost', 'landBoostMinAir', 'padBoost', 'respawnTime', 'trickEarly', 'trickLate', 'trickTime', 'trickBoost'];
const FEEL_KEYS: ScalarKey[] = [
  'steerResponse',
  'steerRelease',
  'steerInputRate',
  'wallTurnTime',
  'wallSpeedLoss',
  'wallScrape',
  'wrongWayDelay',
  'wrongWayRate',
  'stuckTime',
  'offTrackDecel',
];

const RANGES: Record<ScalarKey, [number, number, number]> = {
  maxSpeed: [5, 80, 0.5],
  accel: [1, 60, 0.5],
  brake: [1, 80, 0.5],
  drag: [0, 3, 0.01],
  steerRate: [0.2, 6, 0.05],
  steerAtMax: [0, 1.5, 0.01],
  grip: [0, 30, 0.1],
  offTrackMaxSpeed: [2, 40, 0.5],
  wallBounce: [0, 1, 0.01],
  kartBounce: [0, 1, 0.01],
  kartHitSoft: [0, 30, 0.5],
  kartHitHard: [1, 40, 0.5],
  kartHitLoss: [0, 1, 0.01],
  steerResponse: [1, 30, 0.5],
  steerRelease: [1, 30, 0.5],
  steerInputRate: [1, 40, 0.5],
  wallTurnTime: [0.1, 1, 0.01],
  wallSpeedLoss: [0, 1, 0.01],
  wallScrape: [0, 30, 0.5],
  wrongWayDelay: [0, 2, 0.05],
  wrongWayRate: [1, 12, 0.5],
  stuckTime: [0.3, 3, 0.1],
  offTrackDecel: [1, 30, 0.5],
  driftMinSpeed: [2, 40, 0.5],
  driftMinSpeedOffTrack: [2, 20, 0.5],
  driftTurnMax: [0.2, 5, 0.05],
  driftTurnMin: [0, 4, 0.05],
  driftVisualAngle: [0, 1, 0.01],
  driftGrip: [0, 30, 0.1],
  driftDrag: [0, 1, 0.01],
  boostSpeed: [0, 30, 0.5],
  boostAccel: [5, 200, 1],
  gravity: [5, 50, 0.5],
  slopeFactor: [0, 1, 0.01],
  bankGrip: [0, 3, 0.05],
  airSteer: [0, 1, 0.01],
  landBoost: [0, 3, 1],
  landBoostMinAir: [0, 2, 0.05],
  padBoost: [1, 3, 1],
  respawnTime: [0, 10, 0.25],
  trickEarly: [0, 0.6, 0.01],
  trickLate: [0, 0.6, 0.01],
  trickTime: [0.2, 1, 0.05],
  trickBoost: [1, 3, 1],
};

// Panel de ajuste en vivo; se muestra/oculta con la tecla `. Va abajo a la derecha: arriba está el HUD.
export function createTuningPanel(open: boolean): void {
  const gui = new GUI({ title: t('tuning') });
  Object.assign(gui.domElement.style, { top: 'auto', bottom: '0' });
  if (!open) gui.close();
  for (const key of Object.keys(RANGES) as ScalarKey[]) {
    if (DRIFT_KEYS.includes(key) || FEEL_KEYS.includes(key) || TRACK3D_KEYS.includes(key)) continue;
    const [min, max, step] = RANGES[key];
    gui.add(kartConfig, key, min, max, step);
  }
  const drift = gui.addFolder(t('drift'));
  for (const key of DRIFT_KEYS) {
    const [min, max, step] = RANGES[key];
    drift.add(kartConfig, key, min, max, step);
  }
  for (const i of [0, 1, 2] as const) {
    drift.add(kartConfig.driftLevels, i, 0.1, 6, 0.05).name(`driftLevel${i + 1}`);
    drift.add(kartConfig.boostTime, i, 0.1, 4, 0.05).name(`boostTime${i + 1}`);
  }
  const track3d = gui.addFolder(t('track3d'));
  for (const key of TRACK3D_KEYS) {
    const [min, max, step] = RANGES[key];
    track3d.add(kartConfig, key, min, max, step);
  }
  const feel = gui.addFolder(t('feel'));
  for (const key of FEEL_KEYS) {
    const [min, max, step] = RANGES[key];
    feel.add(kartConfig, key, min, max, step);
  }
  for (const key of Object.keys(MOTION_RANGES) as (keyof typeof motionConfig)[]) {
    const [min, max, step] = MOTION_RANGES[key];
    feel.add(motionConfig, key, min, max, step);
  }
  const effects = gui.addFolder(t('effects'));
  for (const key of Object.keys(FX_RANGES) as (keyof typeof fxConfig)[]) {
    const [min, max, step] = FX_RANGES[key];
    effects.add(fxConfig, key, min, max, step);
  }
  const sound = gui.addFolder(t('sound'));
  for (const key of Object.keys(AUDIO_RANGES) as (keyof typeof audioConfig)[]) {
    const [min, max, step] = AUDIO_RANGES[key];
    sound.add(audioConfig, key, min, max, step);
  }
  const itemsFolder = gui.addFolder(t('items'));
  itemsFolder.add(itemConfig, 'nitroTime', 0.2, 6, 0.05);
  itemsFolder.add(itemConfig, 'nitroSpeed', 0, 40, 0.5);
  itemsFolder.add(itemConfig, 'boxCooldown', 0.5, 15, 0.25);
  itemsFolder.add(itemConfig, 'spinTime', 0.2, 4, 0.05);
  itemsFolder.add(itemConfig, 'spinDrag', 0, 10, 0.1);
  itemsFolder.add(itemConfig, 'nutSpeed', 10, 90, 1);
  itemsFolder.add(itemConfig, 'oilLife', 2, 60, 1);
  const botsFolder = gui.addFolder(t('bots'));
  botsFolder.add(botConfig, 'difficulty', BOT_DIFFICULTIES).name(t('difficulty'));
  botsFolder.add(botConfig, 'lookAhead', 4, 40, 0.5).name(t('lookAhead'));
  const cam = gui.addFolder(t('camera'));
  for (const key of Object.keys(CAMERA_RANGES) as (keyof typeof cameraConfig)[]) {
    const [min, max, step] = CAMERA_RANGES[key];
    cam.add(cameraConfig, key, min, max, step);
  }
  const inkFolder = gui.addFolder(t('ink'));
  inkFolder.add(inkConfig, 'enabled');
  inkFolder.add(inkConfig, 'thickness', 1, 3, 0.1);
  inkFolder.add(inkConfig, 'intensity', 0, 1, 0.01);
  inkFolder.add(inkConfig, 'depthThreshold', 0.002, 0.2, 0.002);
  inkFolder.add(inkConfig, 'normalThreshold', 0.05, 1.5, 0.01);
  inkFolder.add(inkConfig, 'fadeDistance', 10, 300, 1);
  gui.add(
    {
      copy: () => void navigator.clipboard.writeText(JSON.stringify({ ...kartConfig, items: itemConfig, camera: cameraConfig, ink: inkConfig, motion: motionConfig, effects: fxConfig, audio: audioConfig }, null, 2)),
    },
    'copy',
  ).name(t('copyConfig'));
  gui.add(
    {
      reset: () => {
        // Los sliders de niveles y tiempos están atados a estos arreglos: copiar en el lugar.
        const { driftLevels, boostTime, ...scalars } = defaultKartConfig;
        Object.assign(kartConfig, scalars);
        kartConfig.driftLevels.splice(0, driftLevels.length, ...driftLevels);
        kartConfig.boostTime.splice(0, boostTime.length, ...boostTime);
        Object.assign(itemConfig, defaultItemConfig);
        Object.assign(cameraConfig, defaultCameraConfig);
        Object.assign(motionConfig, defaultMotionConfig);
        Object.assign(fxConfig, defaultFxConfig);
        Object.assign(audioConfig, defaultAudioConfig);
        Object.assign(inkConfig, defaultInkConfig);
        gui.controllersRecursive().forEach((c) => c.updateDisplay());
      },
    },
    'reset',
  ).name(t('reset'));

  let visible = true;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Backquote') {
      visible = !visible;
      gui.show(visible);
    }
  });
}
