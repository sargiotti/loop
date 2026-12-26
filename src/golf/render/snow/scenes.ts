// Qué tiene de propio cada Hoyo de Cumbre Nevada, en yardas y visto de arriba. La montaña, el bosque, el cartel y los faroles del camino se arman solos.
import type { Prop } from '../beach/scenes';

type XY = readonly [x: number, y: number];
export interface SnowScene {
  hour: number; // 0 anochece, 0,5 aurora a pleno, 1 amanece. Va subiendo del Hoyo 1 al 18
  sun: number; // de qué lado está la luna: grados hacia la izquierda desde la dirección del tiro
  flakes: number; // cuánto nieva: 0 nada, 0,1 unos copitos, 1 nevada
  mist?: number; // m: altura de la bruma del fondo; más alta tapa el valle como un mar de nubes
  treeline?: number; // m: hasta dónde crecen los pinos de la montaña
  forest?: number; // cuántos, si no es lo normal
  props: readonly Prop[]; // cabana, piedra1, piedra2, muneco
  lamps?: readonly (readonly [x: number, y: number, turn: number])[]; // faroles de más, aparte de los del camino
  own?: { file: string; at: readonly Prop[] }; // piezas propias
  flags?: readonly (readonly XY[])[]; // hileras de banderines, de farol a farol
  bridges?: readonly (readonly [x0: number, y0: number, x1: number, y1: number])[]; // puentes colgantes de pared a pared
  steam?: readonly (readonly [x: number, y: number, size: number])[]; // vapor de las termas
}
export const SNOW_SCENES: Record<string, SnowScene> = {
  refugio: {
    hour: 0, sun: -58, flakes: 0.12,
    props: [['cabana', 74, 74, 62, 1], ['cabana', 127, 108, -68, 0.9], ['muneco', 117, 44, -24, 1], ['cabana', 62, 262, 74, 0.95], ['piedra1', 122, 246, 0, 1]],
    flags: [[[72, 52], [64, 96]], [[130, 88], [136, 132]]],
  },
  paso: {
    hour: 0.05, sun: 48, flakes: 0,
    props: [['piedra2', 80, 96, 0, 1.1], ['piedra1', 122, 92, 60, 0.9], ['muneco', 84, 190, 150, 1]],
    flags: [[[104, 138], [136, 142]], [[88, 137], [104, 138]]],
  },
  lago: {
    hour: 0.1, sun: -62, flakes: 0,
    props: [['cabana', 73, 203, 64, 1], ['muneco', 116, 36, -28, 1], ['piedra1', 112, 224, 40, 1], ['piedra1', 150, 316, 0, 0.8], ['cabana', 150, 326, 200, 0.9]],
    lamps: [[70, 192, 40], [108, 316, 0]],
  },
  cornisa: {
    hour: 0.16, sun: 118, flakes: 0,
    props: [['cabana', 96, 206, -76, 0.95], ['piedra2', 78, 60, 0, 1], ['muneco', 146, 312, 130, 1]],
    flags: [[[40, 60], [38, 100], [37, 140]]],
  },
  rio: {
    hour: 0.22, sun: -50, flakes: 0.1,
    props: [['cabana', 60, 238, 58, 1], ['muneco', 106, 206, -60, 1], ['piedra1', 172, 288, 0, 1.1], ['cabana', 214, 396, -80, 0.95], ['piedra2', 118, 350, 0, 1.1]],
    own: { file: 'nieve-rio', at: [['puente', 121, 142, -4, 1], ['puente', 157, 398, 6, 1.12]] },
  },
  pinguinos: {
    hour: 0.28, sun: 38, flakes: 0,
    props: [['muneco', 84, 28, 20, 1], ['piedra1', 122, 0, 30, 1]],
    own: { file: 'nieve-pinguinos', at: [['iglu', 54, 178, 40, 1], ['iglu', 160, 186, -40, 1], ['pinguino', 62, 168, 70, 1.8], ['pinguino', 151, 178, -60, 1.9], ['pinguino', 147, 181, -30, 1.2], ['pinguino', 78, 196, 30, 1.7], ['pinguino', 118, 27, 200, 1.5]] },
  },
  garganta: {
    hour: 0.34, sun: 20, flakes: 0,
    props: [['piedra2', 74, 120, 0, 1], ['piedra1', 48, 244, 0, 1], ['muneco', 176, 312, 140, 1], ['piedra2', 226, 420, 0, 1]],
    bridges: [[20, 150, 100, 156], [160, 408, 258, 398]],
  },
  puerta: {
    hour: 0.4, sun: -70, flakes: 0.08,
    props: [['piedra1', 130, 98, 0, 1], ['cabana', 46, 180, 82, 1], ['muneco', 118, 246, -40, 1], ['piedra2', 150, 300, 0, 1.1]],
    own: { file: 'nieve-puerta', at: [['arco', 122, 282, -14, 1]] },
  },
  observatorio: {
    hour: 0.5, sun: 62, flakes: 0,
    props: [['cabana', 76, 178, 76, 1], ['muneco', 144, 34, -40, 1], ['piedra1', 190, 306, 0, 1]],
    own: { file: 'nieve-observatorio', at: [['observatorio', 194, 362, 24, 1]] }, flags: [[[186, 346], [196, 330]]],
  },
  teleferico: {
    hour: 0.5, sun: -40, flakes: 0.1, mist: 3,
    props: [['cabana', 124, -6, -160, 1], ['muneco', 82, 8, 30, 1], ['cabana', 152, 214, 200, 0.9]],
    own: { file: 'nieve-teleferico', at: [] },
  },
  salto: {
    hour: 0.56, sun: -48, flakes: 0,
    props: [['cabana', 128, 78, -30, 1], ['piedra1', 168, 176, 0, 1.1], ['muneco', 176, 300, 160, 1], ['piedra2', 150, 146, 0, 1]],
    own: { file: 'nieve-salto', at: [['cascada', 204, 204, 4, 0.98]] },
  },
  molinos: {
    hour: 0.62, sun: 56, flakes: 0, mist: -4,
    props: [['cabana', 128, 284, -150, 1], ['muneco', 98, 262, 0, 1], ['cabana', 194, 424, -100, 0.95], ['piedra1', 62, 210, 0, 1.1], ['muneco', 104, 356, 90, 1]],
    flags: [[[100, 340], [108, 352], [106, 368]]],
  },
  mamut: {
    hour: 0.67, sun: -64, flakes: 0.3,
    props: [['piedra2', 88, 118, 0, 1.2], ['piedra1', 176, 158, 0, 1.2], ['piedra2', 178, 250, 0, 1.1], ['cabana', 134, 366, -120, 0.9]],
    own: { file: 'nieve-mamut', at: [['mamut', 122, 196, 8, 1]] },
  },
  escalones: {
    hour: 0.73, sun: 70, flakes: 0, mist: -5,
    props: [['cabana', 196, 100, -84, 0.95], ['cabana', 100, 136, 56, 1], ['cabana', 182, 238, -52, 1], ['cabana', 100, 212, 66, 0.95], ['muneco', 128, 172, -20, 1], ['cabana', 90, 398, 80, 1]],
    flags: [[[136, 152], [158, 140]], [[110, 224], [118, 246]]],
  },
  glaciar: {
    hour: 0.78, sun: -54, flakes: 0.12, forest: 0.4,
    props: [['muneco', 116, 44, -30, 1], ['piedra2', 62, 268, 0, 1.2]],
    own: { file: 'nieve-glaciar', at: [['barco', 78, 401, 62, 1], ['serac', 80, 407, 20, 0.34], ['serac', 79, 393.5, 70, 0.3], ['serac', 69, 398.5, 150, 0.36], ['serac', 92, 393, 100, 0.42], ['serac', 86, 391, 10, 0.24], ['serac', 136, 214, 0, 1], ['serac', 130, 156, 70, 0.8], ['serac', 88, 336, 30, 1], ['serac', 168, 462, 0, 0.9], ['serac', 104, 498, 120, 1], ['serac', 54, 300, 200, 1.3], ['serac', 196, 320, 160, 1.2]] },
  },
  termas: {
    hour: 0.84, sun: 44, flakes: 0,
    props: [['cabana', 74, 40, 96, 1], ['muneco', 122, 34, -30, 1], ['piedra1', 78, 146, 0, 1]],
    own: { file: 'nieve-termas', at: [['onsen', 72, 180, 60, 1], ['onsen', 141, 188, -70, 1], ['onsen', 112, 143, 10, 0.84]] },
    steam: [[72, 180, 8], [141, 188, 8], [112, 143, 6.5], [90, 206, 5], [134, 214, 5]], flags: [[[86, 200], [104, 208], [126, 206]]],
  },
  cristales: {
    hour: 0.9, sun: -46, flakes: 0.06,
    props: [['piedra2', 178, 120, 0, 1.1], ['muneco', 214, 196, -90, 1], ['piedra1', 160, 246, 0, 1]],
    own: { file: 'nieve-cristales', at: [['cristal', 172, 96, 40, 0.42], ['cristal', 222, 178, 90, 0.5], ['cristal', 160, 196, 10, 0.36], ['cristal', 84, 366, 130, 0.5], ['cristal', 48, 330, 200, 0.45], ['cristal', 218, 60, 0, 0.4]] },
  },
  cumbre: {
    hour: 1, sun: -24, flakes: 0, mist: 5, forest: 0.6,
    props: [['cabana', 92, 350, 120, 1], ['muneco', 134, 340, -140, 1], ['piedra1', 246, 214, 0, 1.1], ['cabana', 240, 244, -110, 0.95]],
    flags: [[[92, 318], [88, 332], [94, 344]], [[130, 344], [136, 330], [134, 312]], [[236, 160], [246, 178], [250, 198]]],
  },
};
const PLAIN: SnowScene = { hour: 0.5, sun: -62, flakes: 0, props: [] };
export const snowScene = (id: string): SnowScene => SNOW_SCENES[id] ?? PLAIN;
