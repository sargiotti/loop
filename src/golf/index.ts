// Golf dentro de Loop (G-01, G-05). Del Club se elige la Pista y cuántos Hoyos; cada Hoyo es un nivel aparte: carga breve, se juega, tarjeta y al siguiente.
// Se descarga solo si se elige golf (`?golf`): los karts no pesan más.
import * as THREE from 'three';
import { createInkPass } from '../render/ink-pass';
import { quality } from '../render/quality';
import { onBack } from '../ui/theme';
import { t } from '../ui/strings';
import { touchEnabled } from '../input/touch';
import { forgetGame } from '../last-game';
import { buildHole, clamp, smooth, YARD } from './sim/hole';
import type { Hole } from './sim/hole';
import { CLUBS, FEET, liePower, PUTTER } from './sim/clubs';
import { cursorAt, judge, puttCursorAt, swingConfig } from './sim/swing';
import type { Quality, Zone } from './sim/swing';
import { BALL_R, DT } from './sim/ball';
import type { BallEvent, Trick } from './sim/ball';
import { advance, lieAngle, lieOf, moving, headingTo, pinDistance, preview, reach, recover, scoreTerm, slopeAt, startHole, strike, suggest, trickSide, zoneFor } from './sim/round';
import type { PlayState, Preview } from './sim/round';
import { buildWorld } from './render/world';
import type { World } from './render/world';
import { beachStage } from './render/beach/sky';
import type { Stage } from './render/stage';
import { createGusts } from './render/gusts';
import { createMarks } from './render/marks';
import { createHoledFx } from './render/holed-fx';
import { createClubView } from './render/club-view';
import { createGolfer } from './render/golfer';
import type { Mood } from './render/golfer';
import { createGolfCamera, followPath } from './render/camera';
import { createRivals } from './render/rivals';
import { createResolution } from './render/resolution';
import { celLight } from './render/cel';
import { createGolfAudio } from './audio';
import type { Mood as Tune } from './music';
import { createHud } from './ui/hud';
import type { Label } from './ui/hud';
import { createHoleLoading } from './ui/loading';
import { createCard } from './ui/card';
import type { CardData } from './ui/card';
import { createClub } from './ui/club';
import { createOptions } from './ui/options';
import { courseOf, createFriends, linkedRoom } from './ui/friends';
import { createTable } from './ui/table';
import { createScout } from './sim/flight';
import type { Party, Progress } from './net/party';
import { COURSES, parOf, pickedCourse } from './courses';
import { saveRound, saveShots, saveTricks, shotsHit, tricksDone } from './records';
import { holeName, lieName, termName, trickName } from './ui/text';

const MIN_LOADING = 1700; // ms: que se alcance a leer
const INTRO = 4.2; // s del vuelo de la bandera a la salida
const PUTT_STROKE = 240; // ms desde que se fija la fuerza del putt hasta que el palo llega a la pelota
const CATCH_UP = 1.1; // s que tarda la cámara en alcanzar la pelota después de verla salir
const SETTLE = 1.15; // s entre que la pelota se queda quieta y el próximo Golpe
const HOLED = 3.1; // s de festejo antes de la tarjeta
const DROP = 0.2; // s que tarda la pelota en llegar al fondo del Hoyo
const HELP_TRICKS = 3; // y cómo se hace el front spin o el backspin, hasta lograrlo estas veces
const HELP_SHOTS = 3; // la ayuda sale solo en los primeros Golpes de todos; después está en la pausa

type Phase = 'club' | 'loading' | 'intro' | 'aim' | 'swing' | 'flight' | 'settle' | 'holed' | 'card';

export function startGolf(root: HTMLElement): void {
  const params = new URLSearchParams(location.search);
  // Sin suavizado propio: a la pantalla llega una imagen ya suavizada por el pase de tinta, y pagarlo dos veces frenaba el celular.
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  const resolution = createResolution(renderer);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  root.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const fog = new THREE.Fog(0xffffff);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.15, 3000);
  celLight();
  const ink = createInkPass(renderer, scene, camera, 0x2a1c3a, 1, { weight: 3, reach: 420 });
  const bounce = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(quality.level === 'low' ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  scene.add(bounce, sun, sun.target);
  // Cada Pista trae su cielo, su sol y su aire.
  let stage: Stage = beachStage();
  const setStage = (next: Stage): void => {
    scene.remove(stage.sky);
    stage = next;
    scene.add(stage.sky);
    sun.color.set(stage.sunColor);
    sun.intensity = stage.sunPower;
    bounce.color.set(stage.skyLight);
    bounce.groundColor.set(stage.groundLight);
    bounce.intensity = stage.fill;
    fog.color.set(stage.fog);
    ink.look = stage.look;
    ink.toLight.copy(stage.sun);
    ink.tint.set(stage.ink);
  };
  setStage(stage);

  const marks = createMarks(scene);
  const gusts = createGusts(scene);
  const fx = createHoledFx(scene);
  const golfer = createGolfer(scene, 'brian');
  const rivals = createRivals(scene, root);
  const cam = createGolfCamera(camera);
  const audio = createGolfAudio(pickedCourse().tune);
  const loading = createHoleLoading(root);
  const card = createCard(root);
  const touch = touchEnabled();
  if (touch) document.documentElement.classList.add('touch');

  const exit = (): void => {
    const url = new URL(location.href);
    url.searchParams.delete('golf');
    url.searchParams.delete('hole');
    url.searchParams.delete('room');
    forgetGame();
    location.href = url.href;
  };
  const clubView = createClubView(renderer);
  const upright = matchMedia('(max-width:700px) and (orientation:portrait)');
  const hud = createHud(root, {
    tap: (at) => tap(at),
    club: (d) => pickClub(d),
    spin: (top, side) => setSpin(top, side),
    trick: () => {
      if (phase !== 'swing') return false;
      setTrick(trickSide(top));
      return true;
    },
    view: () => toggleView(),
    above: () => toggleAbove(),
    pause: () => pause(),
  }, clubView.canvas);
  const options = createOptions(root, audio);
  const clubhouse = createClub(root, {
    play: (c, n) => {
      course = c;
      defs = c.holes.slice(0, n);
      newRound();
    },
    card: (c, best, back) =>
      card.show(
        { title: () => t(c.name), sub: () => `${t('char_brian')} · ${t('golfBest')}`, pars: c.holes.slice(0, best.length).map((d) => d.par), strokes: best, current: null },
        { label: () => t('golfToClub'), go: back },
      ),
    friends: () => {
      clubhouse.hide();
      friends.home();
    },
    settings: () => options.settings(),
    leave: exit,
  });
  const table = createTable(root, hud.top, () => phase === 'aim' && pause(true));
  const friends = createFriends(root, {
    play: (p) => joinRound(p),
    change: () => syncRivals(),
    shot: (seat, hole, now, f) => {
      if (party && now > 0 && hole === index && s && world && phase !== 'loading') rivals.fly(seat.key, seat.slot, seat.name, f);
    },
    leave: () => clubhouse.show(),
  });
  document.documentElement.style.background = '#dff4f8'; // lo que el navegador no deja usar (cámara del teléfono)

  // ---- estado ------------------------------------------------------------------------------------------------
  let course = COURSES[0];
  let defs = course.holes;
  let strokes: (number | null)[] = defs.map(() => null);
  let index = 0;
  let world: World | null = null;
  let s: PlayState | null = null;
  let phase: Phase = 'club';
  let paused = false;
  let party: Party | null = null; // jugando una Ronda con amigos; null: solo
  let scout: ReturnType<typeof createScout> | null = null; // calcula el recorrido del Golpe para mandárselo a los demás
  let shots = shotsHit(); // hasta HELP_SHOTS
  let tricks = tricksDone(); // hasta HELP_TRICKS
  let clock = 0; // s desde que empezó la fase
  let heading = 0;
  let club = 0;
  let [top, side] = [0, 0];
  let trick: Trick | 0 = 0; // flecha apretada mientras volvía la barra
  let overhead = false; // ojo de águila: la cámara va hasta donde cae el Golpe
  let eye = 0; // 0 = atrás de quien pega, 1 = donde cae
  let above = false; // y dentro de esa vista, desde arriba del todo
  let high = 0; // 0 = ojo de águila, 1 = desde arriba
  const pan = { x: 0, z: 0, vx: 0, vz: 0 }; // cuánto se corrió la vista de su lugar, en metros
  const gaze = { north: 0, far: 1 }; // hacia dónde y de qué tan lejos mira el ojo de águila: fijo mientras se apunta
  const plan = { x: 0, z: 0, h: 60, north: 0 }; // encuadre desde arriba: la pelota abajo y la bandera arriba
  let whooshed = false; // ya sonó el palo bajando en este Golpe
  let aim: Preview | null = null;
  let swingAt = 0; // hora del primer toque
  let puttAt = 0; // a qué hora el putter llega a la pelota
  let power: number | null = null;
  let impact: number | null = null;
  let verdict: Quality | null = null;
  let club0 = 0; // -1..1, pose del palo
  let struck = 0; // s desde el impacto
  let freeze = 0; // pausa corta del golpe clavado
  let acc = 0;
  let fast = false;
  let lost = false;
  let watch = 0; // s que la cámara se queda mirando salir la pelota
  let brink: [number, number, number] | null = null; // desde dónde se mira caer una pelota al barranco
  const prev = { x: 0, y: 0, z: 0 };
  const shown = { x: 0, y: 0, z: 0 };
  let holedCut = false;
  let cheered = false; // ya saltó el festejo de este Hoyo

  const putting = (): boolean => club === PUTTER;
  // La música acompaña: tranquila al apuntar, casi callada al pegar, sin batería en el green y completa con la pelota en el aire.
  const moodOf = (p: Phase): Tune => (p === 'loading' ? 'travel' : p === 'swing' ? (putting() ? 'putt' : 'swing') : p === 'aim' ? (putting() ? 'green' : 'aim') : p === 'flight' && putting() ? 'green' : 'full');
  const go = (p: Phase): void => {
    phase = p;
    clock = 0;
    audio.mood(moodOf(p));
  };

  function refreshAim(): void {
    if (!s) return;
    const was = overhead && aim ? { x: viewBase().x + pan.x, z: viewBase().z + pan.z } : null;
    aim = preview(s, heading, club, 1, top, side);
    if (was) holdView(was.x, was.z);
    if (world) marks.aim(aim, s.hole, aim ? floorAt(aim.y) : world.ground, putting());
    refreshHud();
    showGrid();
  }
  // La caída del green: desde la pelota si se está cerca, o desde donde caería si se está mirando con el ojo de águila.
  function showGrid(): void {
    if (!s || !world) return;
    const near = putting() || lieOf(s) === 'fringe' || pinDistance(s) < 25;
    const onGreen = overhead && aim !== null && s.hole.field('green', aim.x, aim.z) < 6;
    world.setGrid(near ? s.ball : onGreen ? aim : null);
  }
  const trickWanted = (): Trick | 0 => (putting() ? 0 : trickSide(top));
  function refreshHud(): void {
    if (!s) return;
    const lie = lieOf(s);
    const tilt = slopeAt(s, heading);
    const played = strokes.reduce<number>((a, v, i) => a + (v === null ? 0 : v - defs[i].par), 0);
    hud.set({
      hole: index + 1, par: s.hole.def.par, length: s.hole.length, stroke: s.strokes + (phase === 'aim' || phase === 'swing' || phase === 'intro' ? 1 : 0), versus: played, above,
      wind: s.wind.speed, windAngle: s.wind.angle - viewNorth(),
      club, reach: reach(s, club), lie, power: putting() ? 1 : liePower(lie, club), top, side, overhead,
      trick: trickWanted(), cue: phase === 'aim' || power === null ? 'idle' : trick && trick === trickWanted() ? 'on' : phase === 'swing' ? 'now' : 'idle',
      grade: putting() ? 0 : (Math.atan(tilt.grade) * 180) / Math.PI, down: tilt.down,
    });
  }
  function nextShot(cutCamera: boolean): void {
    if (!s) return;
    const a = suggest(s);
    ({ heading, club } = a);
    [top, side] = [0, 0];
    trick = 0;
    power = impact = verdict = null;
    overhead = above = false;
    club0 = 0;
    fast = false;
    Object.assign(shown, { x: s.ball.x, y: s.ball.y, z: s.ball.z });
    marks.clearTrail(false);
    go('aim');
    hud.playing(true);
    hud.party(false);
    hud.showBar(true);
    refreshAim();
    if (cutCamera) cam.cut();
  }

  // ---- controles ---------------------------------------------------------------------------------------------
  // Pausar en pleno swing lo suelta: no gasta el Golpe.
  function pause(tableOnly = false): void {
    if (!s || paused || card.isOpen || table.isOpen || phase === 'loading' || phase === 'club' || phase === 'card') return;
    if (phase === 'swing') letGo();
    paused = true;
    held.clear();
    const resume = (): void => void (paused = false);
    if (tableOnly) return showCardSoFar(resume);
    options.pause({
      resume,
      card: () => showCardSoFar(() => {
        resume();
        pause();
      }),
      restart: party ? null : () => {
        resume();
        restartHole();
      },
      club: party ? toRoom : toClub,
      friends: party !== null,
    });
  }
  const pickClub = (d: number): void => {
    if (phase !== 'aim' || !s) return;
    const next = clamp(club + d, 0, PUTTER);
    if (next === club) return;
    const green = putting();
    club = next;
    audio.mood(moodOf(phase));
    audio.play('club', 0.5);
    refreshAim();
    if (overhead && green !== putting()) openView(); // del putt al golpe por el aire (o al revés) se mira otra cosa
  };
  const setSpin = (a: number, b: number): void => {
    if (phase !== 'aim' || paused) return;
    const [t0, s0] = [clamp(a, -1, 1), clamp(b, -1, 1)];
    if (t0 === top && s0 === side) return;
    [top, side] = [t0, s0];
    refreshAim(); // la línea se dobla y sube o baja con el efecto
  };
  // Front spin o backspin: la flecha cuenta desde que se fijó la fuerza hasta que se frena la barra. Vale la última.
  const setTrick = (d: Trick | 0): void => {
    if (phase !== 'swing' || paused || power === null || !d || d === trick || !trickWanted()) return;
    trick = d;
    if (d === trickWanted()) audio.play('tick', 0.35, 1.7);
    refreshHud();
  };
  const viewBase = (): { x: number; z: number } => (above || !aim ? plan : putting() ? s!.hole.pin : aim);
  // m del ojo de águila: cuánto atrás, cuánto arriba y cuánto adelante mira. En PC, más atrás: así entra un cambio de palo sin correr la vista.
  const viewFrom = (): number[] => (camera.aspect < 1 ? [44.5, 23, 12] : [45, 20, 4.5]).map((v) => v * gaze.far);
  const viewNorth = (): number => (above ? plan.north : overhead ? gaze.north : heading);
  function openView(): void {
    Object.assign(pan, { x: 0, z: 0, vx: 0, vz: 0 });
    Object.assign(gaze, { north: heading, far: clamp((aim?.d ?? 90) / 90, 0.45, 1) }); // golpe corto: más cerca
    if (above) framePlan();
  }
  // Al apuntar se mueve el punto donde cae, no la cámara: la vista sigue en (x, z) y solo acompaña si el punto está por salirse.
  function holdView(x: number, z: number): void {
    if (!aim) return;
    const base = viewBase();
    [pan.x, pan.z] = [x - base.x, z - base.z];
    if (putting() && !above) return;
    const a = viewNorth();
    const [dx, dz] = [aim.x - x, aim.z - z];
    const size = above ? plan.h : Math.hypot(viewFrom()[0], viewFrom()[1]);
    const [near, deep] = above ? [size * 0.33, size * 0.36] : [size * (camera.aspect < 1 ? 0.2 : 0.32), size * 0.9];
    const past = (v: number, lo: number, hi: number): number => v - clamp(v, lo, hi);
    const ahead = dx * Math.sin(a) - dz * Math.cos(a);
    const wide = (size + (above ? 0 : clamp(ahead, -near, deep))) * 0.466 * camera.aspect * 0.7; // más cerca de la cámara entra menos a lo ancho
    movePan(past(dx * Math.cos(a) + dz * Math.sin(a), -wide, wide), past(ahead, -near, deep));
  }
  function look(on: boolean, top: boolean): void {
    if (phase !== 'aim' || paused) return;
    audio.play('swing', 0.22, on && (top || !overhead) ? 1.3 : 1);
    [overhead, above] = [on, top];
    if (on) openView();
    refreshHud();
    showGrid();
  }
  const toggleView = (): void => look(!overhead, false);
  const toggleAbove = (): void => look(true, !above);
  function framePlan(): void {
    if (!s || !aim) return;
    const { hole: { pin }, ball } = s;
    const north = Math.atan2(pin.x - ball.x, -(pin.z - ball.z));
    const [c, d] = [Math.cos(north), Math.sin(north)];
    const at = (putting() ? [ball, pin] : [ball, pin, aim]).map((p) => ({ u: p.x * d - p.z * c, v: p.x * c + p.z * d }));
    const [ua, ub] = [Math.min(...at.map((p) => p.u)), Math.max(...at.map((p) => p.u))];
    const [va, vb] = [Math.min(...at.map((p) => p.v)), Math.max(...at.map((p) => p.v))];
    const [u, v] = [(ua + ub) / 2, (va + vb) / 2];
    const h = Math.max((ub - ua) / (camera.aspect < 1 ? 0.48 : 0.6), (vb - va) / (0.75 * camera.aspect), putting() ? 5 : 40) / 2 / Math.tan((25 * Math.PI) / 180);
    Object.assign(plan, { x: u * d + v * c, z: -u * c + v * d, h, north });
  }
  // Corre la vista `right` y `forward` metros según cómo se la está mirando, sin salirse del Hoyo.
  function movePan(right: number, forward: number): void {
    if (!s || !aim) return;
    const a = viewNorth();
    const base = viewBase();
    const { x0, z0, nx, nz } = s.hole;
    const x = base.x + pan.x + Math.cos(a) * right + Math.sin(a) * forward;
    const z = base.z + pan.z + Math.sin(a) * right - Math.cos(a) * forward;
    pan.x = clamp(x, x0 + 20, x0 + nx - 20) - base.x;
    pan.z = clamp(z, z0 + 20, z0 + nz - 20) - base.z;
  }
  const viewSpan = (): number => (above ? plan.h : putting() ? 5 : 32); // m: de más alto se mueve más rápido
  const turnAim = (rad: number): void => {
    if (phase !== 'aim') return;
    heading += rad;
    refreshAim();
  };
  function tap(when: number): void {
    if (!s || paused) return;
    // La hora del toque, salvo que el navegador use otro reloj para los eventos.
    const now = performance.now();
    const at = Math.abs(now - when) < 500 ? when : now;
    if (phase === 'intro' && clock > 0.4) return nextShot(true);
    if (phase === 'flight') return void (fast = true);
    if (phase === 'aim') {
      if (clock < 0.25) return; // el toque que llegó tarde no arranca otra barra
      overhead = above = whooshed = false;
      refreshHud();
      showGrid();
      swingAt = at;
      trick = 0;
      go('swing');
      audio.play('tick', 0.5);
      return;
    }
    if (phase !== 'swing') return;
    const c = (putting() ? puttCursorAt : cursorAt)(at - swingAt);
    if (c.going === 'done') return power === null || !putting() ? letGo() : undefined;
    if (power === null) {
      if (c.x < 0.04) return; // doble toque sin querer
      power = c.x;
      puttAt = performance.now() + PUTT_STROKE;
      audio.play('tick', 0.7, 1.25);
      refreshHud(); // la flecha del efecto empieza a latir
    } else if (impact === null && !putting()) hitBall(c.x);
  }
  // La barra volvió y no se tocó nada: el Golpe no sale ni se cuenta, y se vuelve a apuntar.
  function letGo(): void {
    power = null;
    go('aim');
    refreshHud();
  }
  // Con efecto elegido y la fuerza fijada: qué apretar. Hasta que sale unas veces.
  const trickHelp = (): string => {
    const d = trickWanted();
    if (!d || d === trick || power === null || tricks >= HELP_TRICKS) return '';
    return `${touch ? t('golfTrickTap') : `${t('golfTrickNow')} ${d > 0 ? '↑' : '↓'}`}: ${trickName(d).toLowerCase()}`;
  };
  function hitBall(x: number): void {
    if (!s || power === null) return;
    impact = x;
    const j = judge(x, zoneFor(s, club, power, heading));
    verdict = j.quality;
    const meant = preview(s, heading, club, power, top, side);
    const putt = putting();
    const from = lieOf(s);
    strike(s, { heading, club, power, top: putt ? 0 : top, side: putt ? 0 : side, impact: j, trick });
    const { trick: done } = s.ball;
    if (done && tricks < HELP_TRICKS) saveTricks(++tricks);
    watch = clamp((s.ball.vy / 9.8) * 0.8, 0.45, 1.8); // casi hasta lo más alto; en un golpe corto, menos
    audio.strike({ kind: putt ? 'putt' : /W$/.test(CLUBS[club].id) && club < 3 ? 'wood' : 'iron', quality: putt ? 'good' : j.quality, power, sand: from === 'bunker' || from === 'sand', deep: from === 'rough' });
    if (j.quality === 'perfect' && !putt) hud.nailed();
    freeze = j.quality === 'perfect' && !putt ? 0.09 : 0;
    marks.clearTrail(j.quality === 'perfect');
    Object.assign(prev, { x: s.ball.x, y: s.ball.y, z: s.ball.z });
    struck = acc = 0;
    if (shots < HELP_SHOTS) saveShots(++shots);
    if (party) scout = createScout(s);
    lost = holedCut = false;
    brink = null;
    go('flight');
    if (world) marks.aim(meant, s.hole, meant ? floorAt(meant.y) : world.ground, putt, true);
    hud.playing(false);
    hud.tip(done ? trickName(done) : j.quality === 'perfect' ? '' : t(x > 0 ? 'golfEarly' : 'golfLate'), done);
    refreshHud();
  }

  const held = new Set<string>();
  window.addEventListener('keydown', (e) => {
    if (phase === 'club' || phase === 'loading' || paused || card.isOpen || table.isOpen || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(k)) e.preventDefault();
    if (!e.repeat) {
      held.add(k);
      if (k === 'Space' || k === 'Enter') tap(e.timeStamp);
      else if (k === 'KeyO' || k === 'KeyV' || k === 'Tab') toggleView();
      else if (k === 'KeyC') toggleAbove();
      else if (k === 'KeyM') audio.toggle();
      else if (k === 'KeyP') pause();
    }
    const step = k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0;
    if (step && phase === 'swing') return setTrick(step < 0 ? 1 : -1);
    // Con el ojo de águila acercan o alejan el punto, sin saltar del palo al putter.
    if (step) return overhead && (club + step === PUTTER || putting()) ? undefined : pickClub(step);
    if (overhead) return; // acá W A S D mueve la vista
    if (k === 'KeyW') setSpin(top + 0.25, side);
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
  // Con el ojo de águila arrastrar corre la vista, salvo que se agarre el punto donde cae: ahí también apunta.
  let drag: { id: number; x: number; y: number; view: boolean } | null = null;
  const probe = new THREE.Vector3();
  const nearTarget = (e: PointerEvent): boolean => {
    if (!aim) return false;
    probe.set(aim.x, aim.y, aim.z).project(camera);
    return Math.hypot((probe.x + 1) * 0.5 * innerWidth - e.clientX, (1 - probe.y) * 0.5 * innerHeight - e.clientY) < 46;
  };
  const canvas = renderer.domElement;
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    if (phase === 'intro' || phase === 'flight') return tap(e.timeStamp);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, view: overhead && !nearTarget(e) };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    if (drag.view && overhead) {
      const m = ((above ? plan.h : viewSpan() * 1.15) * 0.93) / innerHeight; // metros por píxel
      movePan(-dx * m, dy * m * (above ? 1 : 1.7));
    } else if (overhead && s && (above || !putting())) {
      // El punto donde cae va con el dedo, también cuando el efecto lo corre de la línea recta.
      probe.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2, 0.5).unproject(camera).sub(camera.position);
      if (!aim || probe.y > -0.01 * probe.length()) return; // el dedo está en el cielo
      const k = -(camera.position.y - aim.y) / probe.y;
      const to = Math.atan2(camera.position.x + probe.x * k - s.ball.x, -(camera.position.z + probe.z * k - s.ball.z));
      const off = to - headingTo(s, aim.x, aim.z);
      turnAim(Math.atan2(Math.sin(off), Math.cos(off)));
    } else turnAim(dx * (putting() ? 0.0011 : 0.0022) * (overhead ? 0.5 : 1));
    [drag.x, drag.y] = [e.clientX, e.clientY];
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
    } else if (e.kind === 'abyss') { // se va al barranco: un silbido que baja y, al rato, un golpecito allá lejos
      audio.play('fly', 0.4, 0.7);
      setTimeout(() => audio.play('thud', 0.14, 0.6), 1100);
    } else if (e.kind === 'tree') audio.play('leaves', 0.8);
    else if (e.kind === 'stone') {
      audio.play('thud', clamp(e.speed / 12, 0.4, 1));
      audio.play('pole', clamp(e.speed / 18, 0.2, 0.7), 0.5);
    } else if (e.kind === 'sand') audio.play('puff', clamp(e.speed / 14, 0.4, 1));
    else if (e.kind === 'pole') audio.play('pole', clamp(e.speed / 14, 0.3, 1));
    else if (e.kind === 'lip') audio.play('pole', 0.3, 0.7);
    else if (e.kind === 'cup') audio.play('cup', 1);
    else if (e.kind === 'ring') {
      audio.play('ring', 0.9);
      world?.flare();
    } else if (e.kind === 'cloud') audio.play('cloud', 0.75);
    else if (e.kind === 'bell') audio.play('bell', clamp(0.45 + e.speed / 30, 0.5, 1));
  }
  function landed(): void {
    if (!s) return;
    const { ball } = s;
    if (ball.mode === 'holed') {
      strokes[index] = s.strokes;
      go('holed');
      const d = s.strokes - s.hole.def.par;
      const { pin } = s.hole;
      fx.fire({ x: pin.x, y: world?.ground(pin.x, pin.z) ?? pin.y, z: pin.z }, s.hole.normal(pin.x, pin.z, { x: 0, y: 1, z: 0 }), s.strokes === 1 ? 3 : d < 0 ? 2 : d === 0 ? 1 : 0, DROP);
      world?.setGrid(null);
      hud.tip('');
      hud.party(true);
      cheered = false;
      report();
      return;
    }
    lost = ball.mode === 'lost';
    if (!lost) report();
    if (lost) hud.pop(t(s.hole.def.place ? 'golfLostOut' : s.hole.mesa ? 'golfLostAbyss' : 'golfLost'), '', false, 1.6);
    else if (!putting()) {
      const y = Math.hypot(ball.x - s.from.x, ball.z - s.from.z) / YARD;
      hud.pop(`${Math.round(y)} y`, lieName(lieOf(s)), false, 1.3);
    }
    refreshHud();
    go('settle');
  }

  // ---- Ronda y Hoyos -----------------------------------------------------------------------------------------
  const paint = (): Promise<void> => new Promise((r) => (document.hidden ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))));
  const of = (a: number, b: number): string => t('golfOf').replace('{a}', String(a)).replace('{b}', String(b));
  // En memoria hay un solo Hoyo: el anterior se va antes de armar el nuevo.
  function dropHole(): void {
    if (world) {
      scene.remove(world.group);
      world.dispose();
      world = null;
    }
    s = scout = null;
    fx.stop();
    rivals.clear();
    marks.clearTrail(false);
    hud.show(false);
    hud.title(null);
  }
  function newRound(): void {
    party = null;
    table.use(null);
    strokes = defs.map(() => null);
    seed = Math.floor(Math.random() * 1e6);
    void loadHole(0);
  }
  function leaveHole(): void {
    turn++;
    go('club');
    paused = false;
    dropHole();
    club3d(false);
    club0 = 0;
  }
  function toClub(): void {
    leaveHole();
    clubhouse.show();
  }

  // ---- con amigos --------------------------------------------------------------------------------------------
  // Entra a la Ronda de la Sala, o sigue donde había quedado (al recargar, o al volver de la Sala).
  function joinRound(p: Party): void {
    if (!p.round) return;
    party = p;
    course = courseOf(p);
    defs = course.holes.slice(0, p.round.length);
    seed = p.round.seed;
    const mine = p.me && p.progress(p.me);
    strokes = defs.map((_, i) => mine?.done[i] ?? null);
    paused = false;
    clubhouse.hide();
    options.close();
    seen.clear();
    table.use(p);
    void loadHole(mine?.done.length ?? 0, mine);
  }
  function toRoom(): void {
    leaveHole();
    party = null;
    table.use(null);
    friends.room();
  }
  function report(): void {
    if (!party?.round || !s) return;
    const { ball } = s;
    const done = strokes.filter((v) => v !== null);
    party.report({ round: party.round.id, hole: index, done, now: s.strokes, ball: ball.mode === 'holed' ? null : [ball.x, ball.z] });
  }
  const seen = new Map<string, number>(); // cuántos Hoyos había terminado cada uno, para avisar cuando suma otro
  function syncRivals(): void {
    if (!party) return;
    for (const seat of party.seats) {
      if (seat.key === party.me?.key) continue;
      const g = party.progress(seat);
      const n = g?.done.length ?? 0;
      const before = seen.get(seat.key);
      seen.set(seat.key, n);
      if (before !== undefined && n === before + 1 && phase !== 'loading') {
        const d = g!.done[n - 1] - defs[n - 1].par;
        table.say(seat.slot, `${seat.name} · ${t('golfHole')} ${n} · ${termName(scoreTerm(g!.done[n - 1], defs[n - 1].par), d)}`);
      }
      if (!s || phase === 'loading') continue;
      // Hasta que sale, está parado en el mismo lugar que todos: recién se lo muestra con el primer Golpe.
      const here = g && g.hole === index && g.ball && g.now > 0 && party.online(seat);
      rivals.place(seat.key, seat.slot, seat.name, here ? { x: g.ball![0], z: g.ball![1] } : null);
    }
    table.draw();
  }
  const club3d = (on: boolean): void => void (renderer.domElement.style.visibility = on ? '' : 'hidden');
  let turn = 0; // cada carga; si mientras tanto se pide otra (nueva Ronda, o salir), la vieja se descarta
  async function loadHole(i: number, from: Progress | null = null): Promise<void> {
    const mine = ++turn;
    index = i;
    const def = defs[i];
    go('loading');
    audio.setTune(course.tune);
    loading.show(course, `${defs.length} ${t('golfHoles')} · ${t('golfPar')} ${parOf(defs)}`, `${t('golfHole')} ${of(i + 1, defs.length)}`, holeName(def.id));
    table.visible(false);
    const since = performance.now();
    await paint();
    if (mine !== turn) return;
    clubhouse.hide();
    dropHole();
    const hole: Hole = buildHole(def);
    const next = startHole(hole, seed + i);
    if (from?.hole === i && from.now > 0 && from.ball) {
      const [x, z] = from.ball;
      Object.assign(next.ball, { x, z, y: hole.floor(x, z) + BALL_R, mode: 'rest' });
      Object.assign(next, { strokes: from.now, from: { x, z } });
    }
    loading.chips([`${t('golfPar')} ${def.par}`, `${hole.length} y`, `${t('golfWind')} ${next.wind.speed} m/s`]);
    loading.progress(0.3);
    await paint();
    if (mine !== turn) return;
    const [w] = await Promise.all([buildWorld(hole, (k) => mine === turn && loading.progress(0.3 + k * 0.6)), golfer.ready]);
    if (mine !== turn) return w.dispose();
    world = w;
    scene.add(w.group);
    setStage(w.stage);
    audio.setPlace(w.stage.place, w.stage.night);
    s = next;
    lost = false;
    w.setWind(s.wind.angle, s.wind.speed);
    gusts.set(s.wind.angle, s.wind.speed);
    Object.assign(shown, { x: s.ball.x, y: s.ball.y, z: s.ball.z });
    const a = suggest(s);
    ({ heading, club } = a);
    marks.aim(null, hole, w.ground, false);
    renderer.compile(scene, camera);
    await paint();
    const left = MIN_LOADING - (performance.now() - since);
    if (left > 0) await new Promise((r) => setTimeout(r, left));
    if (mine !== turn) return;
    club3d(true);
    cam.cut();
    go('intro');
    refreshHud();
    hud.title(holeName(def.id), `${t('golfHole')} ${i + 1} · ${t('golfPar')} ${def.par} · ${hole.length} y`);
    loading.hide();
    report();
    syncRivals();
  }
  let seed = 0;
  function restartHole(): void {
    if (!s) return;
    s = startHole(s.hole, seed + index);
    strokes[index] = null;
    lost = false;
    fx.stop();
    hud.showBar(true);
    nextShot(true);
  }
  const cardData = (sub: () => string, current: number | null): CardData => ({ title: () => t(course.name), sub, pars: defs.map((d) => d.par), strokes, current });
  // Desde la pausa: cómo viene la Ronda hasta acá.
  function showCardSoFar(back: () => void): void {
    if (party) return table.show({ title: () => t('golfTable'), sub: () => `${t(course.name)} · ${defs.length} ${t('golfHoles')}`, main: { label: () => t('resume'), go: back } });
    card.show(cardData(() => `${t('golfHole')} ${of(index + 1, defs.length)} · ${holeName(defs[index].id)}`, null), { label: () => t('resume'), go: back });
  }
  function showCard(): void {
    go('card');
    hud.show(false);
    const at = index;
    const own = strokes[at] ?? 0;
    const term = (): string => termName(scoreTerm(own, defs[at].par), own - defs[at].par);
    if (party) {
      const more = at + 1 < defs.length;
      if (!more && strokes.every((v) => v !== null)) saveRound(course.id, strokes as number[]);
      return table.show({
        title: () => (more ? term() : t('golfRoundEnd')),
        sub: () => (more ? `${t('golfHole')} ${of(at + 1, defs.length)} · ${holeName(defs[at].id)}` : `${t(course.name)} · ${defs.length} ${t('golfHoles')}`),
        main: more ? { label: () => t('golfNextHole'), go: () => void loadHole(at + 1) } : { label: () => t('golfToRoom'), go: toRoom },
      });
    }
    if (at + 1 < defs.length) {
      card.show(cardData(() => `${t('golfHole')} ${of(at + 1, defs.length)} · ${term()}`, at), { label: () => t('golfNextHole'), go: () => void loadHole(at + 1) });
      return;
    }
    const done = strokes.filter((v) => v !== null);
    const best = done.length === defs.length && saveRound(course.id, done);
    card.show(cardData(() => `${t('golfRoundEnd')}${best ? ` · ${t('golfNewBest')}` : ''}`, at), { label: () => t('playAgain'), go: newRound }, { label: () => t('golfToClub'), go: toClub });
  }

  // Desde dónde pegó. Si la embocó de lejos, cuando la cámara corta al Hoyo ya está cerca: así se lo ve festejar.
  function whereFrom(): { x: number; z: number } {
    const { from, hole: { pin } } = s!;
    const d = pinFrom();
    const k = phase !== 'flight' && holedCut && d > 7 ? 5 / d : 1;
    return { x: pin.x + (from.x - pin.x) * k, z: pin.z + (from.z - pin.z) * k };
  }
  const pinFrom = (): number => (s ? Math.hypot(s.hole.pin.x - s.from.x, s.hole.pin.z - s.from.z) : 0);

  // El suelo que se ve, o el puente si está justo abajo de `y`.
  const floorAt = (y: number) => (x: number, z: number): number => Math.max(world!.ground(x, z), s!.hole.decks.length ? s!.hole.deck(x, z, y) : -Infinity);
  // ---- cámara ------------------------------------------------------------------------------------------------
  function frameCamera(dt: number): void {
    if (!s) return;
    const { hole } = s;
    const f = (a: number, forward: number, right: number): [number, number] => [Math.sin(a) * forward + Math.cos(a) * right, -Math.cos(a) * forward + Math.sin(a) * right];
    const b = shown;
    const ground = Math.max(0, hole.floor(b.x, b.z, b.y));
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
      if (eye > 0.001 && aim) {
        // Viaja por la curva del Golpe y termina arriba de donde cae; en el putt, sobre el Hoyo.
        const u = smooth(0, 1, eye);
        const m = (a: number, c: number): number => a + (c - a) * u;
        const putt = putting();
        let [x, y, z] = [m(b.x, hole.pin.x), 0, m(b.z, hole.pin.z)];
        if (!putt) {
          const k = u * (aim.path.length - 1);
          const i = Math.min(aim.path.length - 2, Math.floor(k));
          [x, y, z] = [0, 1, 2].map((q) => aim!.path[i][q] + (aim!.path[i + 1][q] - aim!.path[i][q]) * (k - i));
        }
        const floor = Math.max(0, hole.height(x, z));
        y = Math.max(y, floor);
        const [behind, up, ahead] = viewFrom();
        const face = m(heading, gaze.north);
        const [ox, oz] = f(face, -(putt ? m(3.6, 2.6) : m(5.6, behind)), m(putt ? 1.05 : 0.7, 0));
        const [lx, lz] = f(face, putt ? m(3, 0.1) : m(14, ahead), 0);
        // Corrida con W A S D o el dedo: sigue el suelo. Desde arriba, un plano del Hoyo.
        const [px, pz] = [pan.x * u, pan.z * u];
        const step = Math.max(0, hole.height(x + px, z + pz)) - floor;
        const w = smooth(0, 1, high);
        const n = (a: number, c: number): number => a + (c - a) * w;
        const [cx, cz] = [plan.x + pan.x, plan.z + pan.z];
        const back = plan.h * 0.02;
        cam.want(
          [n(x + ox + px, cx - Math.sin(plan.north) * back), n(y + step + (putt ? m(1.75, 4.2) : m(2.5, up)), hole.pin.y + plan.h), n(z + oz + pz, cz + Math.cos(plan.north) * back)],
          [n(x + lx + px, cx), n(m(y, floor) + step, hole.pin.y), n(z + lz + pz, cz)],
        );
        cam.update(dt, hole, 13, 13, 50);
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
    // Vuelo: se queda atrás de quien pegó mirando salir la pelota, después sale a buscarla y baja con ella.
    // Mira siempre hacia donde se apuntó, sin girar con la pelota: si sale torcida, se la ve irse para ese lado.
    const { ball } = s;
    const out = (b.x - s.from.x) * Math.cos(heading) + (b.z - s.from.z) * Math.sin(heading); // m de desvío, + = derecha
    const lag = clamp(out * 0.4, -2.8, 2.8) * Math.min(1, camera.aspect);
    const close = putting() || phase === 'holed' || (ball.mode !== 'air' && Math.hypot(ball.vx, ball.vz) < 14);
    const chase = phase === 'flight' && !putting() && ball.mode === 'air' ? smooth(watch, watch + CATCH_UP, ball.t) : 1;
    // Bajita y casi quieta: quien pegó termina el movimiento abajo y la pelota se va achicando arriba.
    const tall = camera.aspect < 1;
    const [ox0, oz0] = f(heading, tall ? -7.4 : -6.6, tall ? 0.2 : 0.8);
    const stood = [s.from.x + ox0, hole.floor(s.from.x, s.from.z) + 1.75, s.from.z + oz0] as const;
    const away = Math.hypot(b.x - stood[0], b.z - stood[2]);
    const turned = out * (tall ? 0.85 : 0.6); // si sale torcida gira un poco, pero sin perder de vista a quien pegó
    const seen = [b.x - Math.cos(heading) * turned, b.y - away * (tall ? 0.15 : 0.17) * smooth(0, 0.6, ball.t), b.z - Math.sin(heading) * turned] as const;
    if (chase === 0) {
      cam.want(stood, seen);
      cam.update(dt, hole, 2.6, 7, 46);
      return;
    }
    if (phase === 'holed' && clock > 0.75) {
      if (!holedCut) cam.cut();
      holedCut = true;
      // Desde atrás del Hoyo: la bandera adelante y quien pegó al fondo.
      const back = Math.atan2(hole.pin.x - s.from.x, -(hole.pin.z - s.from.z));
      const [ox, oz] = f(back, 3.1, 1.5 + clock * 0.25);
      const [lx, lz] = f(back, -clamp(pinFrom() * 0.35, 0, 2.2), 0);
      cam.want([hole.pin.x + ox, hole.pin.y + 1.25, hole.pin.z + oz], [hole.pin.x + lx, hole.pin.y + 0.55, hole.pin.z + lz]);
      cam.update(dt, hole, 2.2, 4, 50);
      return;
    }
    if (putting()) {
      // Al llegar al Hoyo se acerca, para ver si entra.
      const near = 1 - smooth(0.3, 2.6, Math.hypot(hole.pin.x - b.x, hole.pin.z - b.z));
      const [ox, oz] = f(heading, -3.4 + 1.3 * near, 1.5 - 0.6 * near);
      cam.want([b.x + ox, ground + 1.75 - 0.2 * near, b.z + oz], [b.x, ground - 0.1, b.z]);
      cam.update(dt, hole, 2.4, 5, 46);
      return;
    }
    // Al barranco no se baja: la cámara se queda en lo alto y la mira caer.
    if (hole.mesa && (brink || (hole.surface(b.x, b.z) === 'water' && b.y < Math.min(hole.height(s.from.x, s.from.z), hole.pin.y) - 1))) {
      brink ??= [camera.position.x, camera.position.y, camera.position.z];
      cam.want(brink, [b.x, brink[1] + (b.y - brink[1]) * 0.5, b.z]);
      cam.update(dt, hole, 3, 6, 46);
      return;
    }
    // Subida a un río de nube, o bajando por un caminito: de atrás y por arriba, así los bordes no la tapan.
    if (ball.mode === 'ride' || (ball.mode === 'roll' && hole.chutes.length && hole.surface(b.x, b.z) === 'path' && Math.hypot(ball.vx, ball.vz) > 1.5)) {
      const way = Math.atan2(ball.vx, -ball.vz);
      const [ox, oz] = f(way, -8, 0);
      const [lx, lz] = f(way, 5, 0);
      const path = followPath(ball.mode === 'ride' ? hole.flumes.map((q) => q.pts) : hole.chutes, b, 8, 5);
      if (path) cam.want([path[0][0], Math.max(path[0][1], b.y) + 3.8, path[0][2]], path[1]);
      else cam.want([b.x + ox, b.y + 3.8, b.z + oz], [b.x + lx, b.y, b.z + lz]);
      cam.update(dt, hole, 4, 5, 52);
      return;
    }
    const h = Math.max(0, b.y - ground);
    // Un poco al costado: así se ve la curva y cuánto falta para el piso.
    const [ox, oz] = f(heading, close ? -6 : -12, (close ? 1.5 : 6) - lag);
    const [lx, lz] = f(heading, close ? 2 : 8, (close ? 0 : 1) - lag);
    const down = ball.vy < 0 ? smooth(0, 18, -ball.vy) : 0;
    const to = [b.x + ox, b.y + (close ? 2.6 : 2.2 + 2.2 * down), b.z + oz] as const;
    const at = [b.x + lx, b.y - Math.min(h, 5) * down * 0.8, b.z + lz] as const;
    const mix = (p: readonly [number, number, number], q: readonly [number, number, number]): [number, number, number] => [p[0] + (q[0] - p[0]) * chase, p[1] + (q[1] - p[1]) * chase, p[2] + (q[2] - p[2]) * chase];
    const [x, y, z] = mix(stood, to);
    cam.want([x, y + 8 * Math.sin(Math.PI * chase ** 0.6), z], mix(seen, at)); // sale por arriba: derecho se llevaba puestos los árboles y postes de la salida
    cam.update(dt, hole, close ? 3 : 10 - 5.8 * chase, 7, 52);
  }

  // ---- un cuadro ---------------------------------------------------------------------------------------------
  const pinAt = new THREE.Vector3();
  let time = 0;
  let last = performance.now();
  function frame(now: number): void {
    requestAnimationFrame(frame);
    const gap = now - last;
    const dt = clamp(gap / 1000, 0, 0.05);
    last = now;
    time += dt;
    clock += dt;
    if (phase === 'club') resolution.idle(gap);
    if (!s || !world || paused || phase === 'loading') return resolution.rest();
    // Con la tarjeta puesta alcanza con el último cuadro.
    if (phase === 'card' && clock > 0.5) return resolution.rest();
    resolution.drew(gap);

    if (phase === 'intro' && clock > INTRO + 0.3) nextShot(true);
    if (phase === 'intro') hud.show(clock > INTRO * 0.8);
    else if (phase !== 'card') {
      hud.show(true);
      hud.title(null);
    }
    if (phase === 'aim') {
      const key = (k: string): number => (held.has(k) ? 1 : 0);
      const turn = key('ArrowRight') - key('ArrowLeft');
      if (overhead) {
        // La vista arranca y frena suave.
        const pace = viewSpan() * 1.1;
        const k = 1 - Math.exp(-9 * dt);
        pan.vx += ((key('KeyD') - key('KeyA')) * pace - pan.vx) * k;
        pan.vz += ((key('KeyW') - key('KeyS')) * pace - pan.vz) * k;
        if (Math.hypot(pan.vx, pan.vz) > 0.01) movePan(pan.vx * dt, pan.vz * dt);
      }
      aimHold = turn ? aimHold + dt : 0;
      const pace = (putting() ? 0.07 : 0.1) + Math.min(1, aimHold / 0.9) ** 2 * (putting() ? 0.35 : 0.75); // toque corto = ajuste fino
      const close = overhead && !above && !putting() ? 0.45 : 1; // mirando de cerca donde cae, el punto va más despacio
      if (turn) turnAim(turn * pace * close * dt * (held.has('ShiftLeft') || held.has('ShiftRight') ? 0.35 : 1));
      hud.tip(shots >= HELP_SHOTS ? '' : overhead ? t(touch ? 'golfViewHelpTouch' : 'golfViewHelp') : t(touch ? 'golfHelpTouch' : 'golfHelp'));
    }
    let x: number | null = null;
    if (phase === 'swing') {
      const putt = putting();
      const c = (putt ? puttCursorAt : cursorAt)(now - swingAt);
      x = putt ? (power ?? c.x) : c.x;
      hud.tip(shots < HELP_SHOTS ? power === null ? t('golfTapPower') : putt ? '' : t('golfTapImpact') : trickHelp());
      if (power === null && c.going === 'down' && c.x <= 0.02) {
        // Volvió sin fijar la fuerza: no cuenta.
        go('aim');
        x = null;
      } else if (c.going === 'done' && !(putt && power !== null)) {
        letGo();
        x = null;
      }
      // El palo sube con la barra y baja para llegar justo cuando el cursor cruza la zona blanca.
      const left = putt ? (power === null ? Infinity : (puttAt - now) / 1000) : c.going === 'up' ? Infinity : (c.x * swingConfig.downTime) / 1000;
      if (left < 0.26 && power !== null && !whooshed) {
        whooshed = true;
        audio.play('swing', (putting() ? 0.08 : 0.3) + 0.3 * (putting() ? 0 : power), 0.85 + 0.3 * power);
      }
      const rise = Math.max(0.42, power ?? 0.42 + 0.58 * Math.max(0, c.x));
      const goal = left < 0.24 ? smooth(0, 1, Math.max(0, left / 0.24)) * rise : c.going === 'up' && power === null ? smooth(0, 1, c.x) * rise : rise;
      club0 += (goal - club0) * (1 - Math.exp(-(left < 0.24 ? 60 : 9) * dt));
      if (putt && power !== null && left <= 0) hitBall(0);
    } else if (phase !== 'aim' && phase !== 'intro') {
      struck += dt;
      if (struck > 1.1 && struck - dt <= 1.1) hud.showBar(false);
      const read = s.ball.trick ? 2.2 : 1.1; // el nombre del golpe especial se lee con más calma
      if (struck > read && struck - dt <= read) hud.tip('');
      const finish = putting() ? -(power ?? 0.5) * 0.7 : -1;
      const u = 1 - Math.exp(-struck * (putting() ? 7 : 9));
      club0 = finish * u;
    } else club0 += (0 - club0) * (1 - Math.exp(-8 * dt));

    // De a poco: todo el recorrido junto podría trabar el cuadro del golpe en un celular.
    const flight = scout?.(160);
    if (flight) {
      scout = null;
      party?.shot(index, s.strokes, flight);
    }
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
      }
    } else if (phase === 'settle' && clock > SETTLE) {
      if (lost) {
        recover(s);
        report();
      }
      const near = Math.hypot(s.ball.x - camera.position.x, s.ball.z - camera.position.z) < 12;
      nextShot(!near);
    } else if (phase === 'holed') {
      if (!cheered && clock > DROP) {
        // La pelota tocó el fondo: recién ahí salta todo.
        cheered = true;
        const d = s.strokes - s.hole.def.par;
        audio.play('pop', d <= 0 ? 0.7 : 0.4, d <= 0 ? 1 : 0.8);
        if (d <= 0) audio.play('good', 0.7, d < 0 ? 1.12 : 1);
        hud.pop(termName(scoreTerm(s.strokes, s.hole.def.par), d), '', d < 0, HOLED - DROP, true);
      }
      if (clock > HOLED) showCard();
    }

    const active = phase === 'aim' || phase === 'swing';
    // Después de pegar, la barra se queda como estaba: ya no depende de dónde anda la pelota.
    if (active) Object.assign(barAt, { putt: putting(), zone: zoneFor(s, club, power ?? Math.max(0, x ?? 0), heading), reach: reach(s, club), bend: lieAngle(s, heading), pin: pinDistance(s) / reach(s, club) });
    if (active || struck < 1.2) hud.bar({ x, power, impact, quality: verdict, ...barAt });
    // El jugador se queda donde pegó mientras la pelota vuela.
    const stand = phase === 'flight' || phase === 'settle' || phase === 'holed' || phase === 'card' ? whereFrom() : s.ball;
    eye = active ? clamp(eye + (overhead ? dt / 0.95 : -dt / 0.5), 0, 1) : 0;
    high = clamp(high + (above ? dt / 0.8 : -dt / 0.5), 0, 1);
    if (!active) high = 0;
    golfer.root.visible = eye < 0.12;
    const scenePhase = phase as Phase;
    if (scenePhase !== 'card' && scenePhase !== 'club' && scenePhase !== 'loading') {
      const over = s.strokes - s.hole.def.par;
      const floor = floorAt(Infinity);
      golfer.update(dt, time, {
        phase: scenePhase, clock, s: club0, club, heading, at: { x: stand.x, y: floor(stand.x, stand.z), z: stand.z },
        ball: shown, pin: s.hole.pin, camera: camera.position, mood: (over < 0 ? 'great' : over === 0 ? 'good' : 'bad') as Mood, sorry: lost, ground: floor,
      });
    }

    // La barra ocupa el borde de abajo: la imagen se corre para arriba y la pelota queda a la vista.
    const [vw, vh] = [window.innerWidth, window.innerHeight];
    const raise = !active ? 0 : eye < 0.5 ? (vw < vh ? 0.13 : 0.15) : above ? 0.07 : vw < vh ? 0.18 : vh <= 480 ? 0.1 : 0;
    lift += (vh * raise - lift) * (1 - Math.exp(-6 * dt));
    if (lift > 0.5) camera.setViewOffset(vw, vh, 0, lift, vw, vh);
    else if (camera.view?.enabled) camera.clearViewOffset();
    frameCamera(dt);
    stage.sky.position.copy(camera.position);
    // Mientras vuela, las aspas van con el reloj de la pelota: lo que se ve es lo que la frena.
    s.clock = phase === 'flight' && moving(s.ball) ? s.ball.at + s.ball.t + acc : s.clock + dt;
    world.update(time, camera, s.ball, s.clock);
    marks.update({ ball: s.ball, ...shown }, s.hole, floorAt(shown.y), camera, time, putting());
    // El viento se ve al apuntar y, más tenue, con la pelota en el aire. En el green no cuenta, y durante el swing no nacen trazos: distraerían.
    const airy = !putting() && phase !== 'holed' && phase !== 'card';
    gusts.update(dt, time, camera, world.ground, airy && phase !== 'swing' && phase !== 'settle', !airy ? 0 : phase === 'flight' ? 0.5 : 1);
    fx.update(dt, vh * renderer.getPixelRatio());
    if (party) {
      table.visible(phase !== 'intro' && phase !== 'card' && phase !== 'holed' && !(overhead && upright.matches));
    }
    // Dónde cae y en qué piso, con el ojo de águila
    let fall: Label | null = null;
    if (eye > 0.9 && aim && !putting()) {
      pinAt.set(aim.x, aim.y, aim.z).project(camera);
      if (Math.abs(pinAt.x) < 1 && Math.abs(pinAt.y) < 1) fall = { x: (pinAt.x + 1) * 0.5 * vw, y: (1 - pinAt.y) * 0.5 * vh, text: `${Math.round(aim.d)} y · ${lieName(s.hole.surface(aim.x, aim.z), s.hole.def)}` };
    }
    // Cartelito de la bandera: cuánto falta y si está más arriba o más abajo. Si la bandera se sale de la pantalla, queda en el borde.
    let flag: Label | null = null;
    const { pin } = s.hole;
    const far = clamp(camera.position.distanceTo(pinAt.set(pin.x, pin.y, pin.z)) / 42, 1, 3.6);
    const foot = (1 - pinAt.project(camera).y) * 0.5 * vh;
    pinAt.set(pin.x, pin.y + 2.7 * far, pin.z).project(camera);
    const d = pinDistance(s);
    // De lejos cuelga por debajo, sobre el pasto: arriba taparía lo que hay detrás del green.
    hang += ((d > 230 && eye < 0.5 ? 1 : 0) - hang) * (1 - Math.exp(-7 * dt));
    if (pinAt.z < 1 && (active || phase === 'flight')) {
      const rise = pin.y - (s.ball.y - BALL_R);
      const up = active && Math.abs(rise) >= (putting() ? 0.05 : 0.5) ? ` · ${rise > 0 ? '↑' : '↓'} ${putting() ? `${Math.round(Math.abs(rise) * 100)} cm` : `${Math.abs(rise).toFixed(1)} m`}` : '';
      const over = (1 - pinAt.y) * 0.5 * vh;
      flag = { x: (pinAt.x + 1) * 0.5 * vw, y: over + (foot + 40 - over) * hang, under: hang > 0.5, text: `${putting() ? `${d * FEET < 10 ? (d * FEET).toFixed(1) : Math.round(d * FEET)} ft` : `${d < 20 ? d.toFixed(1) : Math.round(d)} y`}${up}` };
    }
    const taken = hud.labels(flag, fall);
    rivals.update(dt, s.hole, world.ground, camera, phase === 'swing', taken);
    const focus = eye > 0.5 && aim ? (putting() ? s.hole.pin : aim) : phase === 'intro' ? { x: camera.position.x, y: 0, z: camera.position.z } : shown;
    // Desde arriba la bruma se corre: si no, un Hoyo largo se ve lavado.
    fog.near = stage.fogNear + high * plan.h * 1.6;
    fog.far = stage.fogFar + high * plan.h * 5;
    // Desde arriba se ve mucho más terreno: la caja de las sombras crece con la altura.
    const wide = high > 0.3 ? clamp((plan.h * 0.62) / 45, 1, 6) : 1;
    if (Math.abs(wide - shadeWide) > 0.02) {
      shadeWide = wide;
      Object.assign(sun.shadow.camera, { left: -45 * wide, right: 45 * wide, top: 45 * wide, bottom: -45 * wide, far: 260 * wide });
      sun.shadow.camera.updateProjectionMatrix();
    }
    const [gx, gz] = eye > 0.5 ? (high > 0.3 ? [plan.x + pan.x, plan.z + pan.z] : [focus.x + pan.x, focus.z + pan.z]) : [focus.x, focus.z];
    sun.target.position.set(gx, focus.y, gz);
    sun.position.copy(sun.target.position).addScaledVector(stage.sun, 119.4 * wide);
    clubView.show(club);
    clubView.frame(now, upright.matches);
    ink.render();
  }
  let aimHold = 0;
  let lift = 0; // px
  let hang = 0; // 0 el cartelito va arriba de la bandera, 1 cuelga por debajo
  let shadeWide = 1;
  const barAt: { putt: boolean; zone: Zone; reach: number; bend: number; pin: number } = { putt: false, zone: { white: 1, left: 1, right: 1 }, reach: 1, bend: 0, pin: 0 };
  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });
  if (import.meta.env.DEV) {
    (window as unknown as { __golf: unknown }).__golf = {
      get s() { return s; }, get phase() { return phase; }, get aim() { return aim; }, get pan() { return pan; }, get shots() { return s?.strokes; }, ballAt: marks.ball.position, audio, scene, camera, renderer, ink, rivals, tap,
      wind(speed: number, angle: number) { if (s && world) { s.wind = { speed, angle, x: Math.sin(angle) * speed, z: -Math.cos(angle) * speed }; world.setWind(angle, speed); gusts.set(angle, speed); refreshHud(); } },
      place(x: number, z: number) { if (s) { Object.assign(s.ball, { x, z, y: s.hole.floor(x, z) + BALL_R, mode: 'rest' }); nextShot(true); } },
    };
  }
  requestAnimationFrame(frame);
  club3d(false);
  onBack(pause); // Escape en pleno juego; en el Club manda su propio "volver"
  // `?golf&hole=2` va derecho a ese Hoyo (solo en desarrollo).
  if (import.meta.env.DEV && params.has('hole')) {
    course = COURSES.find((c) => c.id === params.get('course')) ?? course;
    defs = course.holes;
    strokes = defs.map(() => null);
    seed = Math.floor(Math.random() * 1e6);
    void loadHole(clamp(Number(params.get('hole')) - 1, 0, defs.length - 1));
  } else if (linkedRoom()) friends.open(linkedRoom()!);
  else clubhouse.show();
}
