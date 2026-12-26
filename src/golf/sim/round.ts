// Un Hoyo en juego: dónde está la pelota, cuántos Golpes van, qué palo conviene y qué sale de cada toque. Sin Three ni DOM.
import { BALL_R, createBall, DT, GROUND, launchSpeed, puttSpeed, stepBall } from './ball';
import type { Ball, BallEvent, Trick, Wind } from './ball';
import { CLUBS, liePower, LIES, PUTT_SCALES, PUTTER } from './clubs';
import { clamp, random, smooth, YARD } from './hole';
import type { Hole, Surface } from './hole';
import type { Impact, Zone } from './swing';

export interface Shot {
  heading: number; // rad: 0 = hacia -z (adelante), + = derecha
  club: number;
  power: number; // 0..1 de la barra
  top: number; // efecto -1..1
  side: number;
  impact: Impact;
  trick?: Trick | 0; // la flecha que se apretó mientras volvía la barra
}
export interface PlayState {
  hole: Hole;
  ball: Ball;
  wind: Wind & { speed: number; angle: number }; // angle: hacia dónde sopla, como heading
  strokes: number;
  from: { x: number; z: number }; // de dónde salió el último Golpe
  penalty: boolean; // el último Golpe se perdió
  clock: number; // s del Hoyo: por dónde va lo que se mueve a ritmo fijo
}

export const WIND_MAX = 9; // m/s
export function startHole(hole: Hole, seed: number): PlayState {
  const r = random(seed * 7919 + hole.def.seed);
  const speed = 1 + Math.floor(r() * WIND_MAX); // en cualquier Hoyo, de 1 a 9 y para cualquier lado
  const angle = r() * Math.PI * 2 - Math.PI;
  const { x, y, z } = hole.tee;
  return {
    hole, ball: createBall(x, y, z), strokes: 0, from: { x, z }, penalty: false, clock: 0,
    wind: { speed, angle, x: Math.sin(angle) * speed, z: -Math.cos(angle) * speed },
  };
}

export const lieOf = (s: PlayState): Surface => (s.hole.deck(s.ball.x, s.ball.z, s.ball.y) > s.hole.height(s.ball.x, s.ball.z) + 0.05 ? 'fairway' : s.hole.surface(s.ball.x, s.ball.z));
export const pinDistance = (s: PlayState): number => Math.hypot(s.hole.pin.x - s.ball.x, s.hole.pin.z - s.ball.z) / YARD; // yardas
export const headingTo = (s: PlayState, x: number, z: number): number => Math.atan2(x - s.ball.x, -(z - s.ball.z));

// Yardas de la barra a tope para ese palo, desde donde está la pelota.
export function reach(s: PlayState, club: number): number {
  if (club === PUTTER) {
    // La barra más corta que alcanza con un poco de margen. Cuesta arriba hay que pegarle como si estuviera más lejos.
    const d = pinDistance(s);
    const climb = (s.hole.pin.y - s.hole.height(s.ball.x, s.ball.z)) / GROUND.green.roll / YARD;
    const need = Math.max(d * 1.05, (d + climb) * 1.12);
    return PUTT_SCALES.find((v) => v >= need) ?? PUTT_SCALES[PUTT_SCALES.length - 1];
  }
  return CLUBS[club].carry * liePower(lieOf(s), club);
}

// Qué conviene: adónde apuntar (la bandera, o el próximo punto de la ruta) y con qué palo.
export function suggest(s: PlayState): { heading: number; club: number; distance: number } {
  const { hole, ball } = s;
  const lie = lieOf(s);
  const pin = pinDistance(s);
  // Yardas de barra para picar en un punto que está a esa altura. En los Hoyos de mesetas el desnivel es grande y pesa según el palo:
  // el que sale bajo pierde (o gana) mucho más que el que cae parado.
  const need = (club: number, d: number, x: number, z: number): number => {
    const m = hole.height(x, z) - (ball.y - BALL_R);
    if (!hole.mesa) return d + (m / YARD) * 0.9; // cuesta arriba pide más palo
    const k = 0.42 + 0.5 / Math.tan((CLUBS[club].loft * Math.PI) / 180);
    return d + (m > 0 ? (m * k) / Math.max(0.4, 1 - 0.021 * m) : (m * k) / (1 - 0.0125 * m));
  };
  if (lie === 'green' || (lie === 'fringe' && pin < PUTT_SCALES[PUTT_SCALES.length - 1])) return { heading: headingTo(s, hole.pin.x, hole.pin.z), club: PUTTER, distance: pin };
  const longest = lie === 'tee' || lie === 'fairway' ? 0 : 2; // fuera de la calle, sin las maderas largas
  // Lo que se llega con el viento en contra: para no proponer un cruce que hoy no da. Cuánto corregir lo decide el Jugador.
  const far = (x: number, z: number): number => {
    const a = headingTo(s, x, z);
    return reach(s, longest) * (1 + 0.02 * Math.min(0, s.wind.x * Math.sin(a) - s.wind.z * Math.cos(a)));
  };
  let [tx, tz, distance] = [hole.pin.x, hole.pin.z, pin];
  // Entre montañas puede haber una pared en el medio: se va directo solo si algún palo llega volando.
  const clear = (x: number, z: number, d: number): boolean => {
    if (!hole.def.place) return true;
    for (let i = longest; i < PUTTER && reach(s, i) >= need(i, d, x, z); i++) if (preview(s, headingTo(s, x, z), i, Math.min(1, need(i, d, x, z) / reach(s, i))).d > d * 0.88) return true;
    return false;
  };
  if ((hole.mesa ? need(longest, pin, tx, tz) > far(tx, tz) * 0.95 : pin > far(tx, tz) * 1.04) || (pin > 45 && !clear(tx, tz, pin))) {
    // Punto de la ruta más adelantado al que se llega; si con este viento no se llega a ninguno, el que se alcanzaría sin viento
    const walled = !!hole.def.place;
    let passed = -1; // entre paredes el camino puede alejarse un rato de la bandera: no se vuelve a un punto por el que ya se pasó
    if (walled) hole.def.route.forEach(([x, y], i) => Math.hypot(x * YARD - ball.x, -y * YARD - ball.z) < 45 * YARD && (passed = i));
    for (const windy of [true, false]) {
      for (const [x, y] of hole.def.route.slice(passed + 1)) {
        const [wx, wz] = [x * YARD, -y * YARD];
        const d = Math.hypot(wx - ball.x, wz - ball.z) / YARD;
        const left = Math.hypot(wx - hole.pin.x, wz - hole.pin.z) / YARD;
        if (d > 45 && (hole.mesa ? need(longest, d, wx, wz) : d) < (windy ? far(wx, wz) : reach(s, longest)) && left < pin - (walled ? -20 : 25) && clear(wx, wz, d)) [tx, tz, distance] = [wx, wz, d];
      }
      if (distance !== pin) break;
    }
    // Al pie de una pared que ningún palo pasa: se vuelve al punto más cercano desde donde se pueda.
    if (walled && distance === pin && !clear(tx, tz, pin)) {
      let near = Infinity;
      for (const [x, y] of hole.def.route) {
        const [wx, wz] = [x * YARD, -y * YARD];
        const d = Math.hypot(wx - ball.x, wz - ball.z) / YARD;
        if (d > 12 && d < near && d < reach(s, longest) && clear(wx, wz, d)) [near, tx, tz, distance] = [d, wx, wz, d];
      }
    }
    // Quedó cerca de ese punto (un Golpe corto): si más adelante hay dónde picar, conviene avanzar en vez de dar un pasito.
    if (distance < reach(s, longest) * 0.6 && !walled) {
      const next = headingTo(s, hole.pin.x, hole.pin.z);
      for (let i = longest; i < PUTTER; i++) {
        const d = reach(s, i) * 0.95;
        if (d < distance + 20) break;
        const [x, z] = [ball.x + Math.sin(next) * d * YARD, ball.z - Math.cos(next) * d * YARD];
        if (hole.surface(x, z) !== 'fairway') continue;
        [tx, tz, distance] = [x, z, d];
        break;
      }
    }
  }
  let club = longest;
  for (let i = longest; i < PUTTER; i++) if (reach(s, i) >= need(i, distance, tx, tz)) club = i;
  // Al pie de una loma o de una pared, el palo justo pega contra ella: se pasa a uno que salga más parado.
  const heading = headingTo(s, tx, tz);
  const walls = hole.def.place ? 0.86 : 0.4;
  const blocked = (c: number): boolean => preview(s, heading, c, Math.min(1, need(c, distance, tx, tz) / reach(s, c))).d < Math.min(distance, reach(s, c)) * walls;
  if (distance > 25) for (let i = club; i < PUTTER; i++) {
    if (blocked(i)) continue;
    club = i;
    break;
  }
  return { heading, club, distance: need(club, distance, tx, tz) };
}

// Grados que se abre la pelota por el desnivel (+ = derecha): se va para abajo.
export function lieAngle(s: PlayState, heading: number): number {
  const { hole, ball } = s;
  if (lieOf(s) === 'tee' || lieOf(s) === 'green') return 0;
  const [rx, rz] = [Math.cos(heading), Math.sin(heading)];
  const e = 0.9;
  const slope = (hole.height(ball.x + rx * e, ball.z + rz * e) - hole.height(ball.x - rx * e, ball.z - rz * e)) / (2 * e);
  return clamp((-Math.atan(slope) * 180) / Math.PI * 0.45, -8, 8);
}

// Inclinación bajo la pelota: pendiente (m por m) y hacia dónde cae, contra la mira (0 = adelante, + = derecha).
export function slopeAt(s: PlayState, heading: number): { grade: number; down: number } {
  const { hole, ball } = s;
  const e = 0.9;
  const gx = (hole.height(ball.x + e, ball.z) - hole.height(ball.x - e, ball.z)) / (2 * e);
  const gz = (hole.height(ball.x, ball.z + e) - hole.height(ball.x, ball.z - e)) / (2 * e);
  return { grade: Math.hypot(gx, gz), down: Math.atan2(-gx, gz) - heading };
}

// Tamaño de la zona de impacto: cambia poco. El Punto Pangya se achica apenas con piso malo, palo largo y fuerza a tope.
// La roja se estira para un lado y se acorta del otro: cuesta abajo es más larga la derecha (temprano) y cuesta arriba, la izquierda (tarde).
// En pasto alto o arena el palo se frena antes de llegar a la pelota: tarde perdona un poco menos. La velocidad de la barra no cambia nunca.
export function zoneFor(s: PlayState, club: number, power: number, heading: number): Zone {
  const lie = LIES[lieOf(s)].zone;
  const { grade, down } = slopeAt(s, heading);
  const ahead = lieOf(s) === 'tee' ? 0 : clamp((grade * Math.cos(down)) / 0.14, -1, 1); // + = cae hacia adelante
  const skew = clamp(0.35 * ahead + Math.max(0, 1 - lie), -0.4, 0.4);
  const long = 1 + (CLUBS[club].zone - 1) * 0.5;
  const force = 1.05 - 0.1 * smooth(0.5, 1, power);
  return { white: clamp(long * lie * force, 0.82, 1.2), left: lie * (1 - skew), right: lie * (1 + skew) };
}

// Sale por el aire hacia `a` (rad). La usan el Golpe y la mira: así la línea de puntitos muestra el mismo vuelo que va a hacer la pelota.
// El efecto hacia adelante sale más bajo y el de atrás más alto; los dos pican a la misma distancia sin viento.
function launch(b: Ball, a: number, yards: number, club: number, top: number, side: number, duff = 0): void {
  const loft = ((CLUBS[club].loft - top * 6 - duff) * Math.PI) / 180;
  const v = launchSpeed(Math.max(2, yards) * YARD, Math.max(0.12, loft));
  Object.assign(b, {
    mode: 'air', y: b.y + 0.02, vx: Math.sin(a) * v * Math.cos(loft), vz: -Math.cos(a) * v * Math.cos(loft), vy: v * Math.sin(loft),
    top: top - 0.12, side: clamp(side, -1.4, 1.4), // toda pelota sale con algo de efecto hacia atrás
  });
}

// Hacia dónde pide el golpe especial el efecto elegido: arriba, front spin; abajo, backspin. 0: poco corrido, no hay.
export const trickSide = (top: number): Trick | 0 => (top >= 0.25 ? 1 : top <= -0.25 ? -1 : 0);
// Sale si la flecha coincide con el efecto y se clavó. Si no, el Golpe de siempre.
export const trickOf = (shot: Shot): Trick | 0 => (shot.trick && shot.club !== PUTTER && shot.impact.quality === 'perfect' && shot.trick === trickSide(shot.top) ? shot.trick : 0);

export function strike(s: PlayState, shot: Shot): void {
  const { ball } = s;
  const { impact } = shot;
  const yards = reach(s, shot.club) * shot.power * impact.power;
  const a = shot.heading + ((impact.angle + lieAngle(s, shot.heading)) * Math.PI) / 180;
  s.from = { x: ball.x, z: ball.z };
  s.penalty = false;
  s.strokes++;
  Object.assign(ball, { t: 0, drift: 0, top: 0, side: 0, at: s.clock, trick: trickOf(shot), boost: false });
  if (shot.club === PUTTER) {
    const v = puttSpeed(yards * YARD);
    Object.assign(ball, { mode: 'roll', vx: Math.sin(a) * v, vz: -Math.cos(a) * v, vy: 0 });
    return;
  }
  launch(ball, a, yards, shot.club, shot.top, shot.side + impact.curve, impact.quality === 'bad' ? 6 : 0);
  // El vuelo es el mismo: cambia solo lo que hace al picar.
  if (ball.trick) ball.top = ball.trick * 1.2 + 1.6 * shot.top - 0.12;
}

export const moving = (b: Ball): boolean => b.mode === 'air' || b.mode === 'roll' || b.mode === 'float' || b.mode === 'ride';
// Adelanta hasta el próximo cuadro. Devuelve false cuando la pelota ya quedó.
export function advance(s: PlayState, seconds: number, emit: (e: BallEvent) => void): boolean {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) stepBall(s.ball, s.hole, s.wind, emit);
  if (s.ball.t > 60 && moving(s.ball)) s.ball.mode = 'rest'; // por las dudas
  return moving(s.ball);
}

// Pelota perdida: un Golpe más y se repite desde donde salió.
export function recover(s: PlayState): void {
  if (s.ball.mode !== 'lost') return;
  s.strokes++;
  s.penalty = true;
  const { x, z } = s.from;
  s.ball = createBall(x, s.hole.floor(x, z), z);
}

// Por dónde iría el Golpe, con el efecto elegido, sin viento ni error: para dibujar la mira. `path` va de la pelota al primer pique.
export interface Preview { x: number; y: number; z: number; d: number; path: [x: number, y: number, z: number][] }
export function preview(s: PlayState, heading: number, club: number, power: number, top = 0, side = 0): Preview {
  const { hole, ball } = s;
  const yards = reach(s, club) * power;
  const path: Preview['path'] = [];
  if (club === PUTTER) {
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const [x, z] = [ball.x + (Math.sin(heading) * yards * YARD * i) / n, ball.z - (Math.cos(heading) * yards * YARD * i) / n];
      path.push([x, hole.floor(x, z, ball.y), z]);
    }
    const [x, y, z] = path[n];
    return { x, y, z, d: yards, path };
  }
  const b = createBall(ball.x, ball.y - BALL_R, ball.z);
  launch(b, heading + (lieAngle(s, heading) * Math.PI) / 180, yards, club, top, side);
  const open: Hole = { ...hole, trees: [], mills: [], movers: [], rings: hole.rings.filter((r) => !r.to), pin: { x: 1e6, y: 0, z: 1e6 } };
  let hit = false;
  for (let i = 0; i < 2400 && !hit; i++) {
    if (i % 12 === 0) path.push([b.x, b.y, b.z]);
    stepBall(b, open, { x: 0, z: 0 }, () => (hit = true));
  }
  return { x: b.x, y: Math.max(0, hole.floor(b.x, b.z, b.y)), z: b.z, d: Math.hypot(b.x - ball.x, b.z - ball.z) / YARD, path };
}

// Cómo se llama el resultado de un Hoyo.
export type ScoreTerm = 'ace' | 'albatross' | 'eagle' | 'birdie' | 'par' | 'bogey' | 'double' | 'over';
export function scoreTerm(strokes: number, par: number): ScoreTerm {
  if (strokes === 1) return 'ace';
  const d = strokes - par;
  return d <= -3 ? 'albatross' : d === -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : d === 2 ? 'double' : 'over';
}
