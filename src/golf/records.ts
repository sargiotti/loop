// La mejor Ronda de cada Pista y cantidad de Hoyos, guardada en el navegador.
import { readPref, writePref } from '../prefs';

const KEY = 'loop.golf.best';
type Book = Record<string, number[]>; // "playa-3" → Golpes de cada Hoyo

function read(): Book {
  try {
    const b: unknown = JSON.parse(readPref(KEY) ?? '{}');
    if (!b || typeof b !== 'object') return {};
    return Object.fromEntries(Object.entries(b).filter(([, v]) => Array.isArray(v) && v.every((n) => Number.isInteger(n) && n > 0))) as Book;
  } catch {
    return {}; // guardado roto: se empieza de nuevo
  }
}
const sum = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0);

export function bestRound(course: string, length: number): number[] | null {
  const b = read()[`${course}-${length}`];
  return b?.length === length ? b : null;
}
// Guarda la Ronda si mejora la anterior; dice si fue la mejor.
export function saveRound(course: string, strokes: readonly number[]): boolean {
  const old = bestRound(course, strokes.length);
  if (old && sum(old) <= sum(strokes)) return false;
  writePref(KEY, JSON.stringify({ ...read(), [`${course}-${strokes.length}`]: strokes }));
  return true;
}

// Golpes que ya se dieron con la ayuda a la vista.
const HELP = 'loop.golf.shots';
export const shotsHit = (): number => Number(readPref(HELP)) || 0;
export const saveShots = (n: number): void => writePref(HELP, String(n));
// Front spin y backspin logrados: después de unos pocos no se recuerda más cómo se hacen.
const TRICKS = 'loop.golf.tricks';
export const tricksDone = (): number => Number(readPref(TRICKS)) || 0;
export const saveTricks = (n: number): void => writePref(TRICKS, String(n));
