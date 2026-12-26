// Las Pistas de golf: qué cartel las representa y qué Hoyos tienen hechos. Todas comparten la interfaz.
import { readPref, writePref } from '../prefs';
import type { StringKey } from '../ui/strings';
import type { HoleDef } from './sim/hole';
import type { PieceId } from './music-score';
import { CANON_HOLES } from './sim/canon';
import { CIELO_HOLES } from './sim/cielo';
import { ISLA_HOLES } from './sim/holes';
import { NIEVE_HOLES } from './sim/nieve';
import playa from './ui/img/cartel-playa.webp';
import selva from './ui/img/cartel-selva.webp';
import volcan from './ui/img/cartel-volcan.webp';
import kuro from './ui/img/cartel-kuro.webp';
import canon from './ui/img/cartel-canon.webp';
import nave from './ui/img/cartel-nave.webp';
import nieve from './ui/img/cartel-nieve.webp';
import cielo from './ui/img/cartel-cielo.webp';

export interface Course {
  id: string;
  name: StringKey;
  stars: number; // dificultad, de 1 a 5
  img: string;
  back: string; // color del cartel
  sky?: string; // cielo de la pantalla de carga, si no es el de la playa
  tune: PieceId; // la música de fondo
  holes: readonly HoleDef[]; // los que ya se pueden jugar
}
export const COURSES: readonly Course[] = [
  { id: 'playa', name: 'golfCoursePlaya', stars: 1, img: playa, back: '#eaf7f8', tune: 'hamaca', holes: ISLA_HOLES },
  { id: 'canon', name: 'golfCourseCanon', stars: 2, img: canon, back: '#fbe3d2', sky: 'linear-gradient(#f0a3bd,#ffc9a6 55%,#fff0da)', tune: 'faroles', holes: CANON_HOLES },
  { id: 'nieve', name: 'golfCourseNieve', stars: 3, img: nieve, back: '#e6ecff', sky: 'linear-gradient(#2c3a8c,#8f7bd0 60%,#f3b4d0)', tune: 'aurora', holes: NIEVE_HOLES },
  { id: 'cielo', name: 'golfCourseCielo', stars: 4, img: cielo, back: '#e4f3fb', sky: 'linear-gradient(#5aaef0,#bfe6fb 60%,#fff3dc)', tune: 'nubes', holes: CIELO_HOLES },
  { id: 'selva', name: 'golfCourseSelva', stars: 2, img: selva, back: '#e3f4e4', tune: 'marea', holes: [] },
  { id: 'volcan', name: 'golfCourseVolcan', stars: 3, img: volcan, back: '#fdeae2', tune: 'marea', holes: [] },
  { id: 'kuro', name: 'golfCourseKuro', stars: 4, img: kuro, back: '#ebe6f7', tune: 'marea', holes: [] },
  { id: 'nave', name: 'golfCourseNave', stars: 5, img: nave, back: '#fbeedd', tune: 'marea', holes: [] },
];
// La Pista elegida, la misma para jugar solo o armar una Ronda con amigos.
const PICK_KEY = 'loop.golf.course';
export const PLAYABLE = COURSES.filter((c) => c.holes.length);
export const pickedCourse = (): Course => PLAYABLE.find((c) => c.id === readPref(PICK_KEY)) ?? COURSES[0];
export const pickCourse = (c: Course): void => writePref(PICK_KEY, c.id);
export const LENGTHS = [3, 6, 9, 12, 18] as const; // cuántos de los primeros Hoyos se juegan
export type Length = (typeof LENGTHS)[number];
export const parOf = (holes: readonly HoleDef[]): number => holes.reduce((s, d) => s + d.par, 0);
