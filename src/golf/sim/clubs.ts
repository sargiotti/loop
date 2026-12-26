import type { Surface } from './hole';

// Palos: `carry` = yardas en el aire con la barra a tope, en calle y sin viento.
export type ClubId = '1W' | '3W' | '5W' | '4I' | '5I' | '6I' | '7I' | '8I' | '9I' | 'PW' | 'SW' | 'PT';
export interface Club { id: ClubId; carry: number; loft: number; zone: number } // loft: grados de salida; zone: tamaño de la zona blanca
export const CLUBS: readonly Club[] = [
  { id: '1W', carry: 230, loft: 17, zone: 0.88 },
  { id: '3W', carry: 210, loft: 20, zone: 0.92 },
  { id: '5W', carry: 190, loft: 23, zone: 0.97 },
  { id: '4I', carry: 175, loft: 25, zone: 1 },
  { id: '5I', carry: 160, loft: 28, zone: 1.03 },
  { id: '6I', carry: 147, loft: 31, zone: 1.06 },
  { id: '7I', carry: 134, loft: 34, zone: 1.1 },
  { id: '8I', carry: 121, loft: 37, zone: 1.14 },
  { id: '9I', carry: 108, loft: 41, zone: 1.18 },
  { id: 'PW', carry: 92, loft: 46, zone: 1.24 },
  { id: 'SW', carry: 70, loft: 54, zone: 1.3 },
  { id: 'PT', carry: 0, loft: 0, zone: 1 },
];
export const PUTTER = CLUBS.length - 1;
export const FEET = 3; // por yarda: en el green todo se mide en pies
export const PUTT_SCALES = [5, 10, 30].map((ft) => ft / FEET); // las tres barras del putter, en yardas

// Cuánto rinde el golpe según dónde está la pelota, y cuánto se achica la zona blanca.
export const LIES: Record<Surface, { power: number; zone: number }> = {
  tee: { power: 1, zone: 1.05 },
  fairway: { power: 1, zone: 1 },
  fringe: { power: 1, zone: 1 },
  green: { power: 1, zone: 1 },
  semi: { power: 0.95, zone: 0.97 },
  rough: { power: 0.86, zone: 0.93 },
  ice: { power: 0.95, zone: 0.93 },
  path: { power: 1, zone: 1 },
  sand: { power: 0.76, zone: 0.92 },
  bunker: { power: 0.62, zone: 0.89 },
  stream: { power: 0.6, zone: 0.88 },
  water: { power: 0.6, zone: 0.88 },
};
export const liePower = (s: Surface, club: number): number => (CLUBS[club].id === 'SW' && (s === 'bunker' || s === 'sand') ? 0.9 : LIES[s].power);
