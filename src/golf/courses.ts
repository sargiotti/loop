// Las Pistas de golf: qué cartel las representa y qué Hoyos tienen hechos. Todas comparten la interfaz.
import type { StringKey } from '../ui/strings';
import type { HoleDef } from './sim/hole';
import { ISLA_HOLES } from './sim/holes';
import playa from './ui/img/cartel-playa.webp';
import selva from './ui/img/cartel-selva.webp';
import volcan from './ui/img/cartel-volcan.webp';
import kuro from './ui/img/cartel-kuro.webp';
import nave from './ui/img/cartel-nave.webp';

export interface Course {
  id: string;
  name: StringKey;
  stars: number; // dificultad, de 1 a 5
  img: string;
  back: string; // color del cartel
  holes: readonly HoleDef[]; // los que ya se pueden jugar
}
export const COURSES: readonly Course[] = [
  { id: 'playa', name: 'golfCoursePlaya', stars: 1, img: playa, back: '#eaf7f8', holes: ISLA_HOLES },
  { id: 'selva', name: 'golfCourseSelva', stars: 2, img: selva, back: '#e3f4e4', holes: [] },
  { id: 'volcan', name: 'golfCourseVolcan', stars: 3, img: volcan, back: '#fdeae2', holes: [] },
  { id: 'kuro', name: 'golfCourseKuro', stars: 4, img: kuro, back: '#ebe6f7', holes: [] },
  { id: 'nave', name: 'golfCourseNave', stars: 5, img: nave, back: '#fbeedd', holes: [] },
];
export const LENGTHS = [3, 6, 9, 12, 18] as const; // cuántos de los primeros Hoyos se juegan
export type Length = (typeof LENGTHS)[number];
export const parOf = (holes: readonly HoleDef[]): number => holes.reduce((s, d) => s + d.par, 0);
