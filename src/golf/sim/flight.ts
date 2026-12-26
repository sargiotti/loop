// El recorrido de un Golpe, para mostrárselo a los demás: quien pega lo calcula entero apenas sale y lo manda una sola vez. Sin Three ni DOM.
import { DT } from './ball';
import type { Trick } from './ball';
import { advance } from './round';
import type { PlayState } from './round';

export type End = 'rest' | 'lost' | 'holed';
export interface Flight { path: number[]; end: End; trick?: Trick } // x, y, z en centímetros, un punto cada SAMPLE
export const SAMPLE = 0.1; // s
const PER = Math.round(SAMPLE / DT);
const MAX_POINTS = 620; // la simulación corta sola a los 60 s

// Calcula por adelantado, `steps` pasos por llamada: todo junto podría trabar el cuadro del golpe en un celular.
export function createScout(s: PlayState): (steps: number) => Flight | null {
  const copy: PlayState = { ...s, ball: { ...s.ball } };
  const { ball } = copy;
  const path: number[] = [];
  const put = (): void => void path.push(Math.round(ball.x * 100), Math.round(ball.y * 100), Math.round(ball.z * 100));
  put();
  let n = 0;
  return (steps) => {
    for (let i = 0; i < steps; i++) {
      const going = advance(copy, DT, () => {});
      if (!going || ++n % PER === 0) put();
      if (!going) return { path, end: ball.mode === 'holed' ? 'holed' : ball.mode === 'lost' ? 'lost' : 'rest', ...(ball.trick ? { trick: ball.trick } : {}) };
    }
    return null;
  };
}

export const flightTime = (f: Flight): number => (f.path.length / 3 - 1) * SAMPLE;
// Dónde va la pelota a los `t` segundos. Curva suave entre puntos: a 10 por segundo, en línea recta se verían los quiebres.
export function flightAt(f: Flight, t: number, out: { x: number; y: number; z: number }): void {
  const last = f.path.length / 3 - 1;
  const u = Math.max(0, Math.min(last, t / SAMPLE));
  const i = Math.min(last, Math.floor(u));
  const k = u - i;
  const at = (j: number, c: number): number => f.path[Math.max(0, Math.min(last, j)) * 3 + c] / 100;
  const mix = (c: number): number => {
    const [a, b, d, e] = [at(i - 1, c), at(i, c), at(i + 1, c), at(i + 2, c)];
    return b + 0.5 * k * (d - a + k * (2 * a - 5 * b + 4 * d - e + k * (3 * (b - d) + e - a)));
  };
  [out.x, out.y, out.z] = [mix(0), mix(1), mix(2)];
}

// Llega por la red: se acepta solo si tiene la forma justa.
export function decodeFlight(v: unknown): Flight | null {
  const f = v as Partial<Record<keyof Flight, unknown>> | null;
  if (!f || !Array.isArray(f.path) || f.path.length < 6 || f.path.length % 3 || f.path.length > MAX_POINTS * 3) return null;
  if (!f.path.every((n) => Number.isSafeInteger(n) && Math.abs(n as number) < 1e6)) return null;
  if (f.end !== 'rest' && f.end !== 'lost' && f.end !== 'holed') return null;
  return { path: f.path as number[], end: f.end, ...(f.trick === 1 || f.trick === -1 ? { trick: f.trick } : {}) };
}
