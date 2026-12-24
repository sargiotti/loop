// Qué tiene de propio cada Hoyo del cañón, en yardas y visto de arriba (x a la derecha, y hacia la bandera); alturas en metros sobre el río.
// Lo que no se dice se arma solo (backdrop.ts): el cartel al lado de la salida, las mesetas del fondo y los globos.
import type { Prop } from '../beach/scenes';

export type XY = readonly [x: number, y: number];
export interface CanyonScene {
  dusk: number; // hora: 0 tarde dorada, 1 primera noche. Va subiendo del Hoyo 1 al 18
  sun: number; // de qué lado está el sol: grados hacia la izquierda desde la dirección del tiro
  props: readonly Prop[]; // piezas del juego común: cartel, casita, piedras
  own?: { file: string; at: readonly Prop[] }; // la pieza de este Hoyo
  garlands: readonly (readonly [x0: number, y0: number, x1: number, y1: number, sag?: number])[]; // guirnaldas de poste a poste
  chains?: readonly { at: readonly XY[]; sag?: number; flags?: boolean }[]; // varios postes seguidos, con faroles o banderines
  bridges: readonly (readonly [x0: number, y0: number, x1: number, y1: number])[];
  balloons?: readonly (readonly [x: number, y: number, high: number])[];
  buttes: readonly (readonly [x: number, y: number, r: number, h: number, long?: number, turn?: number])[]; // mesetas: radio y alto en metros
  bare?: boolean; // solo las mesetas de la lista
  rail?: { from: XY; to: XY; high: number }; // el viaducto, de meseta a meseta
  fall?: { butte: number; toward: XY; wide: number }; // cascada que cae de una de la lista
  cable?: { from: number; to: number; sag: number }; // teleférico entre dos de la lista
  village?: readonly number[]; // terrazas con casas, de abajo hacia arriba
  boats?: number;
  afloat?: number; // faroles que bajan por el río
  floats: number; // faroles que suben al cielo
}
export const CANYON_SCENES: Record<string, CanyonScene> = {
  mirador: {
    dusk: 0, sun: -74,
    props: [['casita', 184, 318, 24, 1], ['piedra2', 74, 26, 30, 0.8], ['piedra1', 120, 214, 80, 0.7], ['piedra2', 240, 328, 10, 1], ['piedra1', 66, 180, 0, 0.8]],
    garlands: [[108, 29, 160, 168, 8], [183, 184, 196, 282, 7], [77, 21, 77, -6, 1.6], [118, 246, 156, 252, 3], [222, 324, 196, 326, 2]], // la larga marca el atajo: es el primero de la Pista
    bridges: [[97, 34, 93, 92], [156, 264, 178, 287]],
    balloons: [[150, 420, 74], [40, 330, 58], [286, 250, 62], [20, 160, 30], [262, 520, 90], [-60, 470, 66], [236, 150, 40]],
    buttes: [
      [-60, 150, 46, 40, 1.4, 1.4], [-40, 330, 38, 56, 1.2, 0.4], [330, 190, 50, 34, 1.5, 1.2], [345, 400, 42, 62, 1.1, 0.2], [70, 420, 30, 48, 1.3, 0.8], [180, 480, 46, 40, 1.8, 0.1], [40, 620, 64, 84, 1.3, 0.3], [310, 640, 70, 72, 1.5, 0.2],
      [-190, 520, 74, 66, 1.4, 1], [500, 560, 80, 88, 1.3, 1.9], [170, 860, 110, 96, 2.2, 0.05], [-120, 900, 90, 120, 1.2, 0], [480, 980, 120, 110, 1.6, 0.4], [-260, 240, 70, 78, 1.6, 1.5], [540, 260, 80, 70, 1.7, 1.6],
      [150, -190, 60, 60, 1.6, 0.2], [-90, -120, 60, 76, 1.3, 1], [330, -100, 64, 52, 1.4, 2], [-420, 760, 130, 104, 1.4, 1], [760, 800, 140, 130, 1.5, 2],
    ],
    bare: true, floats: 6,
  },
  te: {
    dusk: 0.05, sun: -66, props: [['casita', 147, 203, -36, 1.05]], own: { file: 'canon-tetera', at: [['tetera', 143, 175, -48, 0.85]] },
    garlands: [[80, 21, 80, -6, 1.6]], chains: [{ at: [[112, 212], [131, 219], [151, 216], [161, 200]], sag: 1.7 }], bridges: [], buttes: [], floats: 6,
  },
  serpiente: {
    dusk: 0.1, sun: 70, props: [], own: { file: 'canon-serpiente', at: [['serpiente', 96, 408, 68, 1.15]] },
    garlands: [], chains: [{ at: [[49, 76], [47, 108], [52, 142], [55, 178]], sag: 2.2 }, { at: [[270, 292], [271, 322], [256, 348]], sag: 2 }], bridges: [], buttes: [], floats: 8,
  },
  herradura: {
    dusk: 0.16, sun: -78, props: [], garlands: [[36, 36, 37, 10, 1.6]], chains: [{ at: [[120, 282], [150, 279], [180, 273]], sag: 2 }], bridges: [[78, 127, 135, 145], [161, 156, 210, 169]], buttes: [], floats: 8,
    balloons: [[96, 168, 34], [168, 196, 44], [122, 206, 24], [120, 340, 50], [214, 330, 62], [20, 300, 44], [320, 250, 40], [280, 90, 30], [150, 60, 22], [60, 440, 76], [260, 460, 84], [350, 400, 66]],
  },
  chimeneas: { dusk: 0.22, sun: 72, props: [], garlands: [], chains: [{ at: [[121, 374], [142, 387], [166, 383]], sag: 2 }], bridges: [], buttes: [], floats: 9 },
  nido: { dusk: 0.27, sun: -70, props: [], own: { file: 'canon-nido', at: [['nido', 77, 175, 0, 1]] }, garlands: [[142, 18, 142, -8, 1.6]], bridges: [[123, 32, 134, 110]], buttes: [], floats: 9 },
  reloj: { dusk: 0.33, sun: 76, props: [], own: { file: 'canon-reloj', at: [['reloj', 123, 158, -20, 1]] }, garlands: [[121, 186, 146, 279, 7]], bridges: [], buttes: [], floats: 10 }, // esta marca el vuelo por arriba del cuello
  espiral: { dusk: 0.38, sun: -72, props: [], garlands: [], chains: [{ at: [[231, 48], [282, 103], [305, 179], [278, 264], [209, 305], [138, 291], [100, 241]], sag: 3.4 }], bridges: [], buttes: [], floats: 12 },
  tren: { dusk: 0.44, sun: 74, props: [], garlands: [], chains: [{ at: [[216, 446], [231, 466], [228, 490]], sag: 1.8 }], bridges: [[178, 398, 186, 438]], buttes: [[-70, 269, 50, 60, 1, 0], [385, 269, 52, 64, 1, 0]], rail: { from: [-70, 269], to: [385, 269], high: 21 }, floats: 12 },
  cascada: { dusk: 0.5, sun: -76, props: [], garlands: [[71, 14, 71, -12, 1.6]], chains: [{ at: [[138, 229], [156, 230], [168, 214]], sag: 1.8 }], bridges: [], buttes: [[16, 274, 46, 86, 1.2, 0.7]], fall: { butte: 0, toward: [84, 208], wide: 7 }, floats: 12 },
  pasos: { dusk: 0.56, sun: 70, props: [], garlands: [], chains: [{ at: [[142, 348], [159, 360], [182, 353]], sag: 2 }], bridges: [[64, 32, 74, 112], [85, 148, 95, 178], [108, 214, 119, 240], [130, 264, 140, 302]], buttes: [], floats: 14 },
  escalera: { dusk: 0.62, sun: -74, props: [], garlands: [], chains: [{ at: [[60, 296], [54, 322], [58, 352]], sag: 2 }, { at: [[176, 440], [198, 454], [222, 442]], sag: 2 }], bridges: [[160, 235, 141, 250], [102, 368, 148, 403]], buttes: [], floats: 16 },
  canadon: { dusk: 0.68, sun: 72, props: [], garlands: [[32, 148, 146, 156, 8], [33, 188, 144, 182, 8], [40, 244, 158, 200, 9], [28, 116, 150, 140, 9]], bridges: [], buttes: [], floats: 16 },
  anillo: { dusk: 0.74, sun: -70, props: [], garlands: [[150, 20, 149, -6, 1.6]], bridges: [], buttes: [[10, 425, 38, 58, 1.1, 0.3], [335, 420, 40, 62, 1.1, 0.2]], cable: { from: 0, to: 1, sag: 9 }, floats: 18 },
  olla: { dusk: 0.8, sun: 76, props: [], garlands: [], chains: [{ at: [[143, 190], [147, 207], [142, 223], [130, 234], [114, 237], [98, 234], [86, 223], [81, 207], [85, 190]], sag: 1.5 }], bridges: [], buttes: [], floats: 20 },
  pueblo: { dusk: 0.86, sun: -72, props: [], garlands: [[271, 19, 272, -7, 1.6]], chains: [{ at: [[60, 372], [74, 389], [98, 390]], sag: 2 }], bridges: [], buttes: [[60, 452, 34, 35, 1.9, 0.1], [62, 484, 38, 47, 1.9, 0.05], [70, 524, 46, 62, 1.8, 0], [76, 590, 66, 88, 1.6, 0]], village: [0, 1, 2], floats: 22 },
  tobogan: { dusk: 0.92, sun: 70, props: [], garlands: [], chains: [{ at: [[213, 156], [219, 182], [220, 214], [216, 250], [202, 292], [183, 327]], sag: 1.6, flags: true }, { at: [[190, 186], [193, 216], [189, 252], [172, 290]], sag: 1.6, flags: true }, { at: [[134, 372], [152, 380], [170, 372]], sag: 1.8 }], bridges: [], buttes: [], floats: 24 },
  faroles: {
    dusk: 1, sun: -74, props: [['casita', 48, 420, 60, 1]], own: { file: 'canon-farolon', at: [['farolon', 82, 430, -4, 1.2]] },
    garlands: [[246, 250, 183, 281, 5], [167, 285, 112, 377, 8], [279, 21, 278, -5, 1.6]], chains: [{ at: [[106, 422], [122, 404], [118, 388]], sag: 1.8 }], bridges: [], buttes: [], boats: 5, afloat: 34, floats: 170,
  },
};
const PLAIN: CanyonScene = { dusk: 0.5, sun: -74, props: [], garlands: [], bridges: [], buttes: [], floats: 12 };
export const canyonScene = (id: string): CanyonScene => CANYON_SCENES[id] ?? PLAIN;
