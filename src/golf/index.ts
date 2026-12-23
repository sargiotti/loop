// Golf dentro de Loop (G-01). Cada Hoyo es un nivel aparte: carga breve, se juega, tarjeta y al siguiente.
// Se descarga solo si se elige golf (`?golf`): los karts no pesan más.
import * as THREE from 'three';
import { createInkPass } from '../render/ink-pass';
import { quality } from '../render/quality';
import { onBack } from '../ui/theme';
import { t } from '../ui/strings';
import { touchEnabled } from '../input/touch';
import { buildHole, clamp, smooth, YARD } from './sim/hole';
import type { Hole } from './sim/hole';
import { ISLA_HOLES } from './sim/holes';
import { liePower, LIES, PUTTER } from './sim/clubs';
import { cursorAt, judge, swingConfig } from './sim/swing';
import { BALL_R, DT } from './sim/ball';
import type { BallEvent } from './sim/ball';
import { advance, lieAngle, lieOf, moving, pinDistance, preview, reach, recover, startHole, strike, suggest } from './sim/round';
import type { PlayState, Preview } from './sim/round';
import { buildWorld } from './render/world';
import type { World } from './render/world';
import { createMarks } from './render/marks';
import { createDummy } from './render/dummy';
import { createGolfCamera } from './render/camera';
import { createGolfAudio } from './audio';
import { createHud } from './ui/hud';
import { createHoleLoading } from './ui/loading';
import { createCard } from './ui/card';
import { drawMap } from './ui/map';
import { holeName, lieName } from './ui/text';

const MIN_LOADING = 1300; // ms: que se alcance a leer
const INTRO = 4.2; // s del vuelo de la bandera a la salida
const SETTLE = 1.15; // s entre que la pelota se queda quieta y el próximo Golpe
const HOLED = 2.4; // s de festejo antes de la tarjeta
const SKY = 0xcfd8da;

type Phase = 'loading' | 'intro' | 'aim' | 'swing' | 'flight' | 'settle' | 'holed' | 'card';

export function startGolf(root: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.maxPixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  root.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 260, 1500);
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.15, 3000);
  const ink = createInkPass(renderer, scene, camera);
  scene.add(new THREE.HemisphereLight(0xf4f8fa, 0x9b9488, 1.5));
  const sun = new THREE.DirectionalLight(0xfff4e2, 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(quality.level === 'low' ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  const marks = createMarks(scene);
  const dummy = createDummy(scene);
  const cam = createGolfCamera(camera);
  const audio = createGolfAudio();
  const loading = createHoleLoading(root);
  const card = createCard(root);
  const touch = touchEnabled();
  if (touch) document.documentElement.classList.add('touch');

  const exit = (): void => {
    const url = new URL(location.href);
    url.searchParams.delete('golf');
    url.searchParams.delete('hole');
    location.href = url.href;
  };
  const hud = createHud(root, {
    tap: (at) => tap(at),
    club: (d) => pickClub(d),
    spin: (top, side) => setSpin(top, side),
    view: () => toggleView(),
    exit,
    mute: () => {
      audio.toggle();
      hud.muted(audio.muted);
    },
  }, audio.muted);
  onBack(exit);

  // ---- estado ------------------------------------------------------------------------------------------------
  const defs = ISLA_HOLES;
  let strokes: (number | null)[] = defs.map(() => null);
  let index = 0;
  let world: World | null = null;
  let s: PlayState | null = null;
  let phase: Phase = 'loading';
  let clock = 0; // s desde que empezó la fase
  let heading = 0;
  let club = 0;
  let [top, side] = [0, 0];
  let overhead = false;
  let aim: Preview | null = null;
  let swingAt = 0; // hora del primer toque
  let power: number | null = null;
  let impact: number | null = null;
  let club0 = 0; // -1..1, pose del palo
  let struck = 0; // s desde el impacto
  let freeze = 0; // pausa corta del golpe clavado
  let acc = 0;
  let fast = false;
  let lost = false;
  const prev = { x: 0, y: 0, z: 0 };
  const shown = { x: 0, y: 0, z: 0 };
  let flightDir = 0;

  const putting = (): boolean => club === PUTTER;
  const go = (p: Phase): void => {
    phase = p;
    clock = 0;
  };

  function refreshAim(): void {
    if (!s) return;
    aim = preview(s, heading, club, 1);
    marks.aim(aim, s.hole, putting());
    refreshHud();
    hud.drawMap(s.ball, aim);
  }
  function refreshHud(): void {
    if (!s) return;
    const lie = lieOf(s);
    const played = strokes.reduce<number>((a, v, i) => a + (v === null ? 0 : v - defs[i].par), 0);
    hud.set({
      hole: index + 1, par: s.hole.def.par, length: s.hole.length, stroke: s.strokes + (phase === 'aim' || phase === 'swing' || phase === 'intro' ? 1 : 0), versus: played,
      pin: pinDistance(s), rise: phase === 'flight' ? 0 : s.hole.pin.y - (s.ball.y - BALL_R), wind: s.wind.speed, windAngle: s.wind.angle - heading,
      club, reach: reach(s, club), lie, power: putting() ? 1 : liePower(lie, club), top, side, overhead,
    });
  }
  function nextShot(cutCamera: boolean): void {
    if (!s) return;
    const a = suggest(s);
    ({ heading, club } = a);
    [top, side] = [0, 0];
    power = impact = null;
    overhead = false;
    club0 = 0;
    fast = false;
    Object.assign(shown, { x: s.ball.x, y: s.ball.y, z: s.ball.z });
    marks.clearTrail(false);
    go('aim');
    world?.setGrid(putting() || lieOf(s) === 'fringe' || pinDistance(s) < 25);
    hud.playing(true);
    hud.showBar(true);
    refreshAim();
    if (cutCamera) cam.cut();
  }

  // ---- controles ---------------------------------------------------------------------------------------------
  const pickClub = (d: number): void => {
    if (phase !== 'aim' || !s) return;
    const next = clamp(club + d, 0, PUTTER);
    if (next === club) return;
    club = next;
    audio.play('club', 0.5);
    refreshAim();
  };
  const setSpin = (a: number, b: number): void => {
    if (phase !== 'aim') return;
    [top, side] = [clamp(a, -1, 1), clamp(b, -1, 1)];
    refreshHud();
  };
  const toggleView = (): void => {
    if (phase !== 'aim' || putting()) return;
    overhead = !overhead;
    refreshHud();
  };
  const turnAim = (rad: number): void => {
    if (phase !== 'aim') return;
    heading += rad;
    refreshAim();
  };
  function tap(when: number): void {
    if (!s) return;
    // La hora del toque, salvo que el navegador use otro reloj para los eventos.
    const now = performance.now();
    const at = Math.abs(now - when) < 500 ? when : now;
    if (phase === 'intro' && clock > 0.4) return nextShot(true);
    if (phase === 'flight') return void (fast = true);
    if (phase === 'aim') {
      overhead = false;
      swingAt = at;
      go('swing');
      audio.play('tick', 0.5);
      return;
    }
    if (phase !== 'swing') return;
    const c = cursorAt(at - swingAt);
    if (power === null) {
      if (c.x < 0.04) return; // doble toque sin querer
      power = c.x;
      audio.play('tick', 0.7, 1.25);
    } else if (impact === null) hitBall(c.x);
  }
  function hitBall(x: number): void {
    if (!s || power === null) return;
    impact = x;
    const j = judge(x, LIES[lieOf(s)].zone);
    const putt = putting();
    flightDir = heading;
    strike(s, { heading, club, power, top: putt ? 0 : top, side: putt ? 0 : side, impact: j });
    audio.play(putt ? 'putt' : j.quality === 'perfect' ? 'nailed' : 'hit', j.quality === 'bad' ? 0.6 : 0.95, j.quality === 'bad' ? 0.78 : 1);
    if (!putt) audio.play('swing', 0.45);
    if (j.quality === 'perfect' && !putt) hud.pop(t('golfNailed'), '', true, 1.2);
    freeze = j.quality === 'perfect' && !putt ? 0.09 : 0;
    marks.clearTrail(j.quality === 'perfect');
    Object.assign(prev, { x: s.ball.x, y: s.ball.y, z: s.ball.z });
    struck = acc = 0;
    lost = false;
    go('flight');
    marks.aim(null, s.hole, false);
    hud.playing(false);
    hud.tip(j.quality === 'perfect' ? '' : t(x > 0 ? 'golfEarly' : 'golfLate'));
    refreshHud();
  }

  const held = new Set<string>();
  window.addEventListener('keydown', (e) => {
    if (card.isOpen || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(k)) e.preventDefault();
    if (!e.repeat) {
      held.add(k);
      if (k === 'Space' || k === 'Enter') tap(e.timeStamp);
      else if (k === 'KeyV' || k === 'Tab') toggleView();
      else if (k === 'KeyM') {
        audio.toggle();
        hud.muted(audio.muted);
      }
    }
    if (k === 'ArrowUp') pickClub(-1);
    else if (k === 'ArrowDown') pickClub(1);
    else if (k === 'KeyW') setSpin(top + 0.25, side);
    else if (k === 'KeyS') setSpin(top - 0.25, side);
    else if (k === 'KeyA') setSpin(top, side - 0.25);
    else if (k === 'KeyD') setSpin(top, side + 0.25);
  });
  window.addEventListener('keyup', (e) => {
    held.delete(e.code);
    if (e.code === 'Space') fast = false;
  });
  window.addEventListener('blur', () => held.clear());
  // Arrastrar la pantalla apunta; un toque sin arrastrar no pega (para no gastar un Golpe sin querer).
  let drag: { id: number; x: number } | null = null;
  const canvas = renderer.domElement;
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    if (phase === 'intro' || phase === 'flight') return tap(e.timeStamp);
    drag = { id: e.pointerId, x: e.clientX };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    turnAim((e.clientX - drag.x) * (putting() ? 0.0011 : 0.0022) * (overhead ? 0.7 : 1));
    drag.x = e.clientX;
  });
  for (const k of ['pointerup', 'pointercancel'] as const) {
    canvas.addEventListener(k, () => {
      drag = null;
      fast = false;
    });
  }
  canvas.addEventListener('wheel', (e) => pickClub(Math.sign(e.deltaY)), { passive: true });

  // ---- lo que pasa con la pelota -----------------------------------------------------------------------------
  function onEvent(e: BallEvent): void {
    if (!s) return;
    if (e.kind === 'bounce') {
      const v = clamp(e.speed / 22, 0, 1);
      const soft = e.surface === 'bunker' || e.surface === 'sand';
      if (e.speed > 0.6) audio.play(soft ? 'puff' : 'thud', 0.2 + v * 0.7, e.surface === 'green' ? 1.25 : 1);
    } else if (e.kind === 'splash') {
      audio.play('splash', 0.9);
      if (s.ball.mode === 'float') hud.pop(t('golfDrift'), '', false, 2);
    } else if (e.kind === 'tree') audio.play('leaves', 0.8);
    else if (e.kind === 'pole') audio.play('pole', clamp(e.speed / 14, 0.3, 1));
    else if (e.kind === 'lip') audio.play('pole', 0.3, 0.7);
    else if (e.kind === 'cup') audio.play('cup', 1);
  }
  function landed(): void {
    if (!s) return;
    const { ball } = s;
    if (ball.mode === 'holed') {
      strokes[index] = s.strokes;
      go('holed');
      cam.cut();
      const d = s.strokes - s.hole.def.par;
      if (d <= 0) audio.play('good', 0.7, d < 0 ? 1.12 : 1);
      return;
    }
    lost = ball.mode === 'lost';
    if (lost) hud.pop(t('golfLost'), '', false, 1.6);
    else if (!putting()) {
      const y = Math.hypot(ball.x - s.from.x, ball.z - s.from.z) / YARD;
      hud.pop(`${Math.round(y)} y`, lieName(lieOf(s)), false, 1.3);
    }
    refreshHud();
    hud.drawMap(ball, null);
    go('settle');
  }

  // ---- cargar un Hoyo ----------------------------------------------------------------------------------------
  const paint = (): Promise<void> => new Promise((r) => (document.hidden ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))));
  async function loadHole(i: number): Promise<void> {
    index = i;
    const def = defs[i];
    go('loading');
    hud.show(false);
    hud.title(null);
    loading.show(`${t('track_isla_viaje')} ★`, holeName(def.id), `${t('golfHole')} ${i + 1} · ${t('golfPar')} ${def.par}`);
    const since = performance.now();
    await paint();
    // El Hoyo anterior se va antes de armar el nuevo: en memoria hay uno solo.
    if (world) {
      scene.remove(world.group);
      world.dispose();
      world = null;
    }
    s = null;
    const hole: Hole = buildHole(def);
    const map = drawMap(hole);
    loading.map(map);
    loading.progress(0.3);
    await paint();
    const w = await buildWorld(hole, (k) => loading.progress(0.3 + k * 0.6));
    world = w;
    scene.add(w.group);
    s = startHole(hole, seed + i);
    w.setWind(s.wind.angle, s.wind.speed);
    hud.setMap(map, hole.pin);
    Object.assign(shown, { x: s.ball.x, y: s.ball.y, z: s.ball.z });
    const a = suggest(s);
    ({ heading, club } = a);
    marks.aim(null, hole, false);
    marks.clearTrail(false);
    renderer.compile(scene, camera);
    await paint();
    const left = MIN_LOADING - (performance.now() - since);
    if (left > 0) await new Promise((r) => setTimeout(r, left));
    cam.cut();
    go('intro');
    refreshHud();
    hud.drawMap(s.ball, null);
    hud.title(holeName(def.id), `${t('golfHole')} ${i + 1} · ${t('golfPar')} ${def.par} · ${hole.length} y`);
    loading.hide();
  }
  let seed = Math.floor(Math.random() * 1e6);
  function showCard(): void {
    go('card');
    hud.show(false);
    const more = index + 1 < defs.length;
    const next = more
      ? { label: () => t('golfNextHole'), go: () => void loadHole(index + 1) }
      : {
          label: () => t('playAgain'),
          go: () => {
            strokes = defs.map(() => null);
            seed = Math.floor(Math.random() * 1e6);
            void loadHole(0);
          },
        };
    const title = more ? `${t('golfHole')} ${index + 1} · ${holeName(defs[index].id)}` : `${t('golfRoundEnd')} · ${t('track_isla_viaje')}`;
    card.show({ pars: defs.map((d) => d.par), strokes, current: index, title }, next, { label: () => t('exitToMenu'), go: exit });
  }

  const pinFrom = (): number => (s ? Math.hypot(s.hole.pin.x - s.from.x, s.hole.pin.z - s.from.z) : 0);

  // ---- cámara ------------------------------------------------------------------------------------------------
  function frameCamera(dt: number): void {
    if (!s) return;
    const { hole } = s;
    const f = (a: number, forward: number, right: number): [number, number] => [Math.sin(a) * forward + Math.cos(a) * right, -Math.cos(a) * forward + Math.sin(a) * right];
    const b = shown;
    const ground = Math.max(0, hole.height(b.x, b.z));
    if (phase === 'intro') {
      // De la bandera a la salida, por la ruta.
      const pts = [hole.pin, ...[...hole.def.route].reverse().map(([x, y]) => ({ x: x * YARD, z: -y * YARD })), hole.tee].map((p) => ({ x: p.x, z: p.z, y: Math.max(0, hole.height(p.x, p.z)) }));
      const u = smooth(0.06, 1, clock / INTRO);
      const k = u * (pts.length - 1);
      const i = Math.min(pts.length - 2, Math.floor(k));
      const m = (a: number, c: number): number => a + (c - a) * (k - i);
      const [x, y, z] = [m(pts[i].x, pts[i + 1].x), m(pts[i].y, pts[i + 1].y), m(pts[i].z, pts[i + 1].z)];
      const back = 17 - 9 * u;
      const [ox, oz] = f(heading, -back, 1.4);
      cam.want([x + ox, y + 9 + 12 * Math.sin(u * Math.PI) - 5.5 * u, z + oz], [x - ox * 1.2, y + 1.2, z - oz * 1.2]);
      cam.update(dt, hole, 5, 5, 50);
      return;
    }
    if (phase === 'aim' || phase === 'swing') {
      if (overhead && aim) {
        const [ox, oz] = f(heading, -48, 0);
        const [lx, lz] = f(heading, 6, 0);
        cam.want([aim.x + ox, aim.y + 44, aim.z + oz], [aim.x + lx, aim.y, aim.z + lz]);
        cam.update(dt, hole, 5, 5, 50);
      } else if (putting()) {
        const [ox, oz] = f(heading, camera.aspect < 1 ? -4.8 : -3.6, camera.aspect < 1 ? 0.4 : 1.05);
        const [lx, lz] = f(heading, clamp(pinDistance(s) * 0.45, 1.2, 7), 0.1);
        cam.want([b.x + ox, ground + 1.75, b.z + oz], [b.x + lx, hole.height(b.x + lx, b.z + lz) - 0.1, b.z + lz]);
        cam.update(dt, hole, 7, 7, 46);
      } else {
        const tall = camera.aspect < 1; // teléfono parado: más lejos y centrado entre quien pega y la pelota
        const [ox, oz] = f(heading, tall ? -7.2 : -5.6, tall ? -0.1 : 0.7);
        const [lx, lz] = f(heading, 14, tall ? -0.1 : 0.3);
        cam.want([b.x + ox, ground + 2.5, b.z + oz], [b.x + lx, ground + 0.55, b.z + lz]);
        cam.update(dt, hole, 8, 8, 50);
      }
      return;
    }
    // Vuelo: se queda mirando salir la pelota, la persigue desde atrás y baja con ella.
    const { ball } = s;
    if (Math.hypot(ball.vx, ball.vz) > 2.5) flightDir = Math.atan2(ball.vx, -ball.vz);
    const close = putting() || phase === 'holed' || (ball.mode !== 'air' && Math.hypot(ball.vx, ball.vz) < 14);
    if (phase === 'flight' && ball.t < 0.7 && !putting()) {
      const [ox, oz] = f(heading, -5.6, 0.9);
      cam.want([s.from.x + ox, hole.height(s.from.x, s.from.z) + 2, s.from.z + oz], [b.x, b.y - 4 * smooth(0.1, 0.7, ball.t), b.z]);
      cam.update(dt, hole, 6, 6, 50);
      return;
    }
    if (phase === 'holed') {
      // Desde atrás del Hoyo: la bandera adelante y quien pegó al fondo.
      const back = Math.atan2(hole.pin.x - s.from.x, -(hole.pin.z - s.from.z));
      const [ox, oz] = f(back, 3.1, 1.5 + clock * 0.25);
      const [lx, lz] = f(back, -clamp(pinFrom() * 0.35, 0, 2.2), 0);
      cam.want([hole.pin.x + ox, hole.pin.y + 1.25, hole.pin.z + oz], [hole.pin.x + lx, hole.pin.y + 0.55, hole.pin.z + lz]);
      cam.update(dt, hole, 2.2, 4, 50);
      return;
    }
    if (putting()) {
      const [ox, oz] = f(heading, -3.4, 1.5);
      cam.want([b.x + ox, ground + 1.75, b.z + oz], [b.x, ground - 0.1, b.z]);
      cam.update(dt, hole, 2.4, 5, 46);
      return;
    }
    const h = Math.max(0, b.y - ground);
    // Un poco al costado: así se ve la curva y cuánto falta para el piso.
    const [ox, oz] = f(flightDir, close ? -6 : -12, close ? 1.5 : 6);
    const [lx, lz] = f(flightDir, close ? 2 : 8, close ? 0 : 1);
    const down = ball.vy < 0 ? smooth(0, 18, -ball.vy) : 0;
    cam.want([b.x + ox, b.y + (close ? 2.6 : 2.2 + 2.2 * down), b.z + oz], [b.x + lx, b.y - Math.min(h, 5) * down * 0.8, b.z + lz]);
    cam.update(dt, hole, close ? 3 : 4.2, 7, 52);
  }

  // ---- un cuadro ---------------------------------------------------------------------------------------------
  const pinAt = new THREE.Vector3();
  let time = 0;
  let last = performance.now();
  function frame(now: number): void {
    requestAnimationFrame(frame);
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    time += dt;
    clock += dt;
    if (!s || !world) return;

    if (phase === 'intro' && clock > INTRO + 0.3) nextShot(true);
    if (phase === 'intro') hud.show(clock > INTRO * 0.8);
    else if (phase !== 'card' && phase !== 'loading') {
      hud.show(true);
      hud.title(null);
    }
    if (phase === 'aim') {
      const turn = (held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0);
      aimHold = turn ? aimHold + dt : 0;
      const pace = (putting() ? 0.07 : 0.1) + Math.min(1, aimHold / 0.9) ** 2 * (putting() ? 0.35 : 0.75); // toque corto = ajuste fino
      if (turn) turnAim(turn * pace * dt * (held.has('ShiftLeft') || held.has('ShiftRight') ? 0.35 : 1));
      hud.tip(touch ? t('golfHelpTouch') : t('golfHelp'));
    }
    let x: number | null = null;
    if (phase === 'swing') {
      const c = cursorAt(now - swingAt);
      x = c.x;
      hud.tip(power === null ? t('golfTapPower') : t('golfTapImpact'));
      if (power === null && c.going === 'down' && c.x <= 0.02) {
        // Volvió sin fijar la fuerza: no cuenta.
        go('aim');
        x = null;
      } else if (c.going === 'done') hitBall(c.x);
      // El palo sube con la barra y baja para llegar justo cuando el cursor cruza la zona blanca.
      const left = c.going === 'up' ? Infinity : (c.x * swingConfig.downTime) / 1000;
      const rise = Math.max(0.42, power ?? 0.42 + 0.58 * Math.max(0, c.x));
      const goal = left < 0.24 ? smooth(0, 1, Math.max(0, left / 0.24)) * rise : c.going === 'up' && power === null ? smooth(0, 1, c.x) * rise : rise;
      club0 += (goal - club0) * (1 - Math.exp(-(left < 0.24 ? 60 : 9) * dt));
    } else if (phase !== 'aim' && phase !== 'intro') {
      struck += dt;
      if (struck > 1.1 && struck - dt <= 1.1) {
        hud.showBar(false);
        hud.tip('');
      }
      const finish = putting() ? -(power ?? 0.5) * 0.7 : -1;
      const u = 1 - Math.exp(-struck * (putting() ? 7 : 9));
      club0 = finish * u;
    } else club0 += (0 - club0) * (1 - Math.exp(-8 * dt));

    if (phase === 'flight') {
      if (freeze > 0) freeze -= dt;
      else {
        acc += dt * (fast ? 3 : 1);
        while (acc >= DT) {
          acc -= DT;
          Object.assign(prev, { x: s.ball.x, y: s.ball.y, z: s.ball.z });
          if (!advance(s, DT, onEvent)) break;
        }
        const k = moving(s.ball) ? acc / DT : 1;
        shown.x = prev.x + (s.ball.x - prev.x) * k;
        shown.y = prev.y + (s.ball.y - prev.y) * k;
        shown.z = prev.z + (s.ball.z - prev.z) * k;
        if (!moving(s.ball)) landed();
        else if (Math.floor(time * 12) !== Math.floor((time - dt) * 12)) {
          refreshHud();
          hud.drawMap(s.ball, null);
        }
      }
    } else if (phase === 'settle' && clock > SETTLE) {
      if (lost) recover(s);
      const near = Math.hypot(s.ball.x - camera.position.x, s.ball.z - camera.position.z) < 12;
      nextShot(!near);
    } else if (phase === 'holed' && clock > HOLED) showCard();

    const active = phase === 'aim' || phase === 'swing';
    // Después de pegar, la barra se queda como estaba: ya no depende de dónde anda la pelota.
    if (active) Object.assign(barAt, { zone: LIES[lieOf(s)].zone, reach: reach(s, club), bend: lieAngle(s, heading), pin: pinDistance(s) / reach(s, club) });
    if (active || struck < 1.2) hud.bar({ x, power, impact, ...barAt });
    // El jugador se queda donde pegó mientras la pelota vuela.
    const stand = phase === 'flight' || phase === 'settle' || phase === 'holed' || phase === 'card' ? { x: s.from.x, z: s.from.z } : s.ball;
    dummy.root.visible = !(overhead && phase === 'aim');
    dummy.pose({ x: stand.x, y: s.hole.height(stand.x, stand.z) + BALL_R, z: stand.z }, heading, club0, putting(), time);

    // En pantallas chicas la barra ocupa mucho: la imagen se corre para arriba y la pelota queda a la vista.
    const [vw, vh] = [window.innerWidth, window.innerHeight];
    const small = vh <= 480 || vw < vh;
    lift += ((active && small && !overhead ? vh * (vw < vh ? 0.09 : 0.15) : 0) - lift) * (1 - Math.exp(-6 * dt));
    if (lift > 0.5) camera.setViewOffset(vw, vh, 0, lift, vw, vh);
    else if (camera.view?.enabled) camera.clearViewOffset();
    frameCamera(dt);
    world.update(time, camera);
    marks.update({ ball: s.ball, ...shown }, s.hole, camera, time, putting());
    // Cartelito de la bandera
    pinAt.set(s.hole.pin.x, s.hole.pin.y + 2.7 * clamp(camera.position.distanceTo(pinAt.set(s.hole.pin.x, s.hole.pin.y, s.hole.pin.z)) / 42, 1, 3.6), s.hole.pin.z).project(camera);
    const see = pinAt.z < 1 && Math.abs(pinAt.x) < 0.97 && Math.abs(pinAt.y) < 0.9 && (active || phase === 'flight') && !putting();
    hud.tag(see ? { x: (pinAt.x + 1) * 0.5 * window.innerWidth, y: (1 - pinAt.y) * 0.5 * window.innerHeight, text: `${Math.round(pinDistance(s))} y` } : null);
    const focus = overhead && aim ? aim : phase === 'intro' ? { x: camera.position.x, y: 0, z: camera.position.z } : shown;
    sun.target.position.set(focus.x, focus.y, focus.z);
    sun.position.set(focus.x - 60, focus.y + 95, focus.z + 40);
    ink.render();
  }
  let aimHold = 0;
  let lift = 0; // px
  const barAt = { zone: 1, reach: 1, bend: 0, pin: 0 };
  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });
  if (import.meta.env.DEV) {
    (window as unknown as { __golf: unknown }).__golf = {
      get s() { return s; }, get phase() { return phase; }, get aim() { return aim; }, scene, camera, renderer, tap,
      place(x: number, z: number) { if (s) { Object.assign(s.ball, { x, z, y: s.hole.height(x, z) + BALL_R, mode: 'rest' }); nextShot(true); } },
    };
  }
  requestAnimationFrame(frame);
  const first = import.meta.env.DEV ? clamp(Number(params.get('hole') ?? 1) - 1, 0, defs.length - 1) : 0;
  void loadHole(first);
}
