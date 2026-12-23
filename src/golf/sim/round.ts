// Un Hoyo en juego: dónde está la pelota, cuántos Golpes van, qué palo conviene y qué sale de cada toque. Sin Three ni DOM.
import { BALL_R, createBall, DT, launchSpeed, puttSpeed, stepBall } from './ball';
import type { Ball, BallEvent, Wind } from './ball';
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
}
export interface PlayState {
  hole: Hole;
  ball: Ball;
  wind: Wind & { speed: number; angle: number }; // angle: hacia dónde sopla, como heading
  strokes: number;
  from: { x: number; z: number }; // de dónde salió el último Golpe
  penalty: boolean; // el último Golpe se perdió
}

export function startHole(hole: Hole, seed: number): PlayState {
  const r = random(seed * 7919 + hole.def.seed);
  const [lo, hi] = hole.def.wind;
  const speed = Math.round((lo + r() * (hi - lo)) * 2) / 2;
  const angle = r() * Math.PI * 2 - Math.PI;
  const { x, y, z } = hole.tee;
  return {
    hole, ball: createBall(x, y, z), strokes: 0, from: { x, z }, penalty: false,
    wind: { speed, angle, x: Math.sin(angle) * speed, z: -Math.cos(angle) * speed },
  };
}

export const lieOf = (s: PlayState): Surface => s.hole.surface(s.ball.x, s.ball.z);
export const pinDistance = (s: PlayState): number => Math.hypot(s.hole.pin.x - s.ball.x, s.hole.pin.z - s.ball.z) / YARD; // yardas
export const headingTo = (s: PlayState, x: number, z: number): number => Math.atan2(x - s.ball.x, -(z - s.ball.z));

// Yardas de la barra a tope para ese palo, desde donde está la pelota.
export function reach(s: PlayState, club: number): number {
  if (club === PUTTER) {
    const d = pinDistance(s) * 1.25;
    return PUTT_SCALES.find((v) => v >= d) ?? PUTT_SCALES[PUTT_SCALES.length - 1];
  }
  return CLUBS[club].carry * liePower(lieOf(s), club);
}

// Qué conviene: adónde apuntar (la bandera, o el próximo punto de la ruta) y con qué palo.
export function suggest(s: PlayState): { heading: number; club: number; distance: number } {
  const { hole, ball } = s;
  const lie = lieOf(s);
  const pin = pinDistance(s);
  if (lie === 'green' || (lie === 'fringe' && pin < 30)) return { heading: headingTo(s, hole.pin.x, hole.pin.z), club: PUTTER, distance: pin };
  const longest = lie === 'tee' || lie === 'fairway' ? 0 : 2; // fuera de la calle, sin las maderas largas
  let [tx, tz, distance] = [hole.pin.x, hole.pin.z, pin];
  if (pin > reach(s, longest) * 1.04) {
    // Punto de la ruta más adelantado al que se llega
    for (const [x, y] of hole.def.route) {
      const [wx, wz] = [x * YARD, -y * YARD];
      const d = Math.hypot(wx - ball.x, wz - ball.z) / YARD;
      const left = Math.hypot(wx - hole.pin.x, wz - hole.pin.z) / YARD;
      if (d > 45 && d < reach(s, longest) && left < pin - 25) [tx, tz, distance] = [wx, wz, d];
    }
    // Quedó cerca de ese punto (un Golpe corto): si más adelante hay dónde picar, conviene avanzar en vez de dar un pasito.
    if (distance < reach(s, longest) * 0.6) {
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
  const lift = (hole.height(tx, tz) - (ball.y - BALL_R)) / YARD;
  const need = distance + lift * 0.9; // cuesta arriba pide más palo
  let club = longest;
  for (let i = longest; i < PUTTER; i++) if (reach(s, i) >= need) club = i;
  return { heading: headingTo(s, tx, tz), club, distance: need };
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

// Tamaño de la zona de impacto. Depende de dónde está la pelota (piso e inclinación), del palo y de cuánta fuerza se usa:
// pegarle a tope con un palo largo es más difícil que ir al 80 % con el siguiente. La velocidad de la barra no cambia nunca.
export function zoneFor(s: PlayState, club: number, power: number): Zone {
  const lie = LIES[lieOf(s)].zone;
  if (club === PUTTER) return { white: 1.25 * lie, pink: 1 };
  const tilt = lieOf(s) === 'tee' ? 1 : 1 - 0.45 * smooth(0.03, 0.22, slopeAt(s, 0).grade);
  const force = 1.12 - 0.27 * smooth(0.5, 1, power);
  const white = clamp(CLUBS[club].zone * lie * tilt * force, 0.7, 1.6); // en 0,7 quedan 22 ms para clavarla
  return { white, pink: clamp(0.5 + 0.5 * white, 0.75, 1.15) };
}

export function strike(s: PlayState, shot: Shot): void {
  const { ball } = s;
  const { impact } = shot;
  const yards = reach(s, shot.club) * shot.power * impact.power;
  const a = shot.heading + ((impact.angle * (shot.club === PUTTER ? 0.45 : 1) + lieAngle(s, shot.heading)) * Math.PI) / 180;
  s.from = { x: ball.x, z: ball.z };
  s.penalty = false;
  s.strokes++;
  Object.assign(ball, { t: 0, drift: 0, top: 0, side: 0 });
  if (shot.club === PUTTER) {
    const v = puttSpeed(yards * YARD);
    Object.assign(ball, { mode: 'roll', vx: Math.sin(a) * v, vz: -Math.cos(a) * v, vy: 0 });
    return;
  }
  // El efecto hacia adelante sale más bajo y el de atrás más alto; los dos pican a la misma distancia sin viento.
  const loft = ((CLUBS[shot.club].loft - shot.top * 6 - (impact.quality === 'bad' ? 6 : 0)) * Math.PI) / 180;
  const v = launchSpeed(Math.max(2, yards) * YARD, Math.max(0.12, loft));
  Object.assign(ball, {
    mode: 'air', y: ball.y + 0.02, vx: Math.sin(a) * v * Math.cos(loft), vz: -Math.cos(a) * v * Math.cos(loft), vy: v * Math.sin(loft),
    top: shot.top - 0.12, side: clamp(shot.side + impact.curve, -1.4, 1.4), // toda pelota sale con algo de efecto hacia atrás
  });
}

export const moving = (b: Ball): boolean => b.mode === 'air' || b.mode === 'roll' || b.mode === 'float';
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
  s.ball = createBall(x, s.hole.height(x, z), z);
}

// Por dónde iría el Golpe sin viento ni error: para dibujar la mira. `path` va de la pelota al primer pique.
export interface Preview { x: number; y: number; z: number; d: number; path: [x: number, y: number, z: number][] }
export function preview(s: PlayState, heading: number, club: number, power: number): Preview {
  const { hole, ball } = s;
  const yards = reach(s, club) * power;
  const path: Preview['path'] = [];
  if (club === PUTTER) {
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const [x, z] = [ball.x + (Math.sin(heading) * yards * YARD * i) / n, ball.z - (Math.cos(heading) * yards * YARD * i) / n];
      path.push([x, hole.height(x, z), z]);
    }
    const [x, y, z] = path[n];
    return { x, y, z, d: yards, path };
  }
  const loft = (CLUBS[club].loft * Math.PI) / 180;
  const v = launchSpeed(Math.max(2, yards) * YARD, loft);
  const a = heading + (lieAngle(s, heading) * Math.PI) / 180;
  const b: Ball = { ...createBall(ball.x, ball.y - BALL_R, ball.z), mode: 'air', vx: Math.sin(a) * v * Math.cos(loft), vz: -Math.cos(a) * v * Math.cos(loft), vy: v * Math.sin(loft) };
  const open: Hole = { ...hole, trees: [], pin: { x: 1e6, y: 0, z: 1e6 } };
  let hit = false;
  for (let i = 0; i < 2400 && !hit; i++) {
    if (i % 12 === 0) path.push([b.x, b.y, b.z]);
    stepBall(b, open, { x: 0, z: 0 }, () => (hit = true));
  }
  return { x: b.x, y: Math.max(0, hole.height(b.x, b.z)), z: b.z, d: Math.hypot(b.x - ball.x, b.z - ball.z) / YARD, path };
}

// Cómo se llama el resultado de un Hoyo.
export type ScoreTerm = 'ace' | 'albatross' | 'eagle' | 'birdie' | 'par' | 'bogey' | 'double' | 'over';
export function scoreTerm(strokes: number, par: number): ScoreTerm {
  if (strokes === 1) return 'ace';
  const d = strokes - par;
  return d <= -3 ? 'albatross' : d === -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : d === 2 ? 'double' : 'over';
}
