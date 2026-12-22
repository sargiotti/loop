import { readPref, writePref } from './prefs';

// Elenco de Personajes, sin Three.js: lo usan los menús, la red y el render. El orden es el de la grilla.
export const CHARACTERS = ['brian', 'miss-turbo', 'nona', 'salaryman', 'cangrejo', 'therian', 'sergio', 'dealer'] as const;
export type CharacterId = (typeof CHARACTERS)[number];
export const isCharacter = (v: unknown): v is CharacterId => CHARACTERS.includes(v as CharacterId);

const KEY = 'loop.character';
export const myCharacter = (): CharacterId => {
  const v = readPref(KEY);
  return isCharacter(v) ? v : CHARACTERS[0];
};
export const setMyCharacter = (id: CharacterId): void => writePref(KEY, id);

// Personaje de cada kart: el que eligió cada Jugador (se puede repetir) y, para el resto (Bots), los que nadie usa.
export function assignCharacters(picks: readonly unknown[]): CharacterId[] {
  const chosen = picks.filter(isCharacter);
  const from = chosen.length ? CHARACTERS.indexOf(chosen[0]) + 1 : 0;
  const order = CHARACTERS.map((_, i) => CHARACTERS[(from + i) % CHARACTERS.length]);
  const free = order.filter((c) => !chosen.includes(c));
  let n = 0;
  return picks.map((p) => (isCharacter(p) ? p : (free.length ? free : order)[n++ % (free.length || order.length)]));
}
