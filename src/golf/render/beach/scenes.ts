// Qué tiene de propio cada Hoyo, en yardas y visto de arriba igual que `sim/holes.ts` (x a la derecha, y hacia la bandera). `turn` en grados:
// 0 mira a la salida, 90 a la derecha. Todo queda lejos de la línea de juego: nada de esto choca con la pelota (lo que choca va en `sim/holes.ts`).
export type Prop = readonly [piece: string, x: number, y: number, turn: number, size?: number];
export interface Landmark {
  file: 'isla-tortuga' | 'galeon' | 'cascada' | 'palafito' | 'faro' | 'ballena' | 'puente' | 'ruinas' | 'feria' | 'castillo' | 'arco' | 'molino' | 'casa' | 'caracola' | 'fosil' | 'pulpo' | 'globos' | 'club';
  x: number; y: number; turn: number; size: number;
  sink: number; // m por debajo del mar, o del suelo si está en tierra
  more?: readonly (readonly [x: number, y: number, turn: number, size?: number])[]; // otras iguales
  parts?: readonly Prop[]; // piezas sueltas del mismo archivo
  kites?: readonly (readonly [x: number, y: number, high: number])[]; // barriletes atados en la playa, o globos en el aire (altura sobre el mar)
  spans?: readonly (readonly [x0: number, y0: number, x1: number, y1: number])[]; // puentes, de orilla a orilla
}
export interface Scene {
  props: readonly Prop[]; // utilería en la playa
  far: readonly Prop[]; // islotes y arcos mar adentro
  boats: readonly (readonly [x: number, y: number])[]; // veleros
  gulls: readonly (readonly [x: number, y: number, high: number, round: number, count: number])[];
  nests: readonly (readonly [x: number, y: number])[]; // de dónde salen las tortuguitas
  landmark?: Landmark;
}

export const SCENES: Record<string, Scene> = {
  orilla: {
    props: [
      ['cartel', 98.5, 40.5, 14, 1.35], ['palapa', 170, 152, -58], ['sombrilla', 175, 138, -40], ['sombrilla', 173, 168, -75], ['tablas', 167, 140, -50], ['canoa', 180, 178, 30], ['castillo', 176, 190, -60],
      ['sombrilla', 8, 196, 60], ['sombrilla', 5, 210, 80], ['canoa', 1, 226, -20], ['castillo', 6, 184, 60], ['tablas', 12, 172, 40], ['muelle', 172, 402, 90, 1.5], ['sombrilla', 158, 418, -30],
    ],
    far: [['islote', 330, 505, 20, 1], ['arco', -190, 640, 24, 1.15], ['islote', 390, 800, 130, 1.4], ['islote', -300, 430, 200, 0.85]],
    boats: [[235, 520], [-70, 380], [270, 250]],
    gulls: [[60, 480, 22, 18, 4], [190, 230, 18, 14, 3]],
    nests: [[166, 330], [12, 300], [120, 484]],
    landmark: { file: 'isla-tortuga', x: 14, y: 612, turn: 48, size: 1, sink: 0.4 },
  },
  galeon: {
    props: [
      ['cartel', 98.6, 201.8, 12, 0.95], ['sombrilla', 68, 250, 70], ['castillo', 72, 262, 60], ['tablas', 68, 236, 60], ['canoa', 84, 306, -24], ['sombrilla', 80, 292, 70],
      ['palapa', 190, 312, -80], ['sombrilla', 194, 298, -80], ['muelle', 208, 366, 90, 1.4], ['sombrilla', 199, 350, -80], ['castillo', 82, 392, 60],
    ],
    far: [['islote', -90, 520, 60, 1.1], ['arco', 330, 600, -20, 1.2], ['islote', 60, 720, 10, 1.4], ['islote', -130, 280, 90, 1]],
    boats: [[-10, 330], [280, 300], [190, 640]],
    gulls: [[62, 372, 32, 15, 5], [180, 260, 16, 14, 3]],
    nests: [[78, 280], [196, 330]],
    landmark: { file: 'galeon', x: 56, y: 366, turn: 40, size: 1, sink: 1.6 },
  },
  arroyo: {
    props: [
      ['cartel', 67.8, 34.6, 12, 1.35], ['palapa', 176, 190, -55], ['sombrilla', 184, 178, -40], ['tablas', 168, 176, -40], ['castillo', 190, 192, -60], ['canoa', 10, 90, 20], ['sombrilla', 8, 104, 60],
      ['sombrilla', 312, 400, -60], ['sombrilla', 314, 414, -80], ['castillo', 310, 388, -50], ['muelle', 316, 440, 90, 1.5], ['canoa', 300, 470, -40],
    ],
    far: [['islote', -110, 470, 40, 1.2], ['arco', 60, 610, 16, 1.2], ['islote', 380, 560, 100, 1], ['islote', 420, 300, 10, 0.9], ['islote', 210, 740, 150, 1.4]],
    boats: [[330, 220], [380, 440], [130, 600]],
    gulls: [[300, 230, 20, 18, 4], [30, 330, 30, 14, 4]],
    nests: [[300, 372], [176, 160], [8, 60]],
    landmark: { file: 'cascada', x: -9, y: 306, turn: 56, size: 1.5, sink: 0.6 },
  },
  palafitos: {
    props: [
      ['cartel', 58.5, 36.5, 12, 1.35], ['muelle', 138, 226, 0, 1.35], ['muelle', 138, 208.4, 180, 1.35], ['muelle', 138, 190.8, 0, 1.35], ['muelle', 138, 173.2, 180, 1.35], ['canoa', 122, 170, 24], ['canoa', 156, 162, -64],
      ['palapa', -16, 120, 62], ['sombrilla', -19, 104, 60], ['sombrilla', -22, 138, 74], ['tablas', -14, 133, 50], ['castillo', -24, 150, 60], ['canoa', -28, 168, -16], ['sombrilla', 266, 148, 90], ['castillo', 268, 134, 80],
      ['muelle', 2, 318, -90, 1.35], ['muelle', -15.6, 318, 90, 1.35], // otras dos cabañas, a la vista desde la salida también en el celular
    ],
    far: [['islote', -170, 400, 20, 1.1], ['arco', -210, 170, 70, 1.1], ['islote', 60, 560, 130, 1.3], ['islote', 350, 520, 200, 1], ['islote', 420, 260, 60, 1.2]],
    boats: [[-110, 260], [330, 380], [330, 60]],
    gulls: [[160, 150, 24, 18, 4], [-30, 260, 18, 14, 3]],
    nests: [[-24, 196], [262, 112], [20, 334]],
    landmark: { file: 'palafito', x: 138, y: 158.8, turn: 0, size: 1.35, sink: -0.1, more: [[130.2, 206, 90], [145.8, 195, -90], [130.2, 186, 90], [145.8, 176, -90], [-30, 318, -90], [-12, 310.2, 180]] },
  },
  faro: {
    props: [
      ['cartel', 85.5, 32, 12, 1.35], ['palapa', 36, 92, 60], ['sombrilla', 36, 74, 66], ['tablas', 38, 105, 40], ['canoa', 31, 120, -20], ['sombrilla', 147, 90, -70], ['sombrilla', 143, 106, -60], ['castillo', 138, 120, -60],
      ['muelle', 179, 318, 90, 1.4], ['canoa', 184, 332, 40], ['sombrilla', 164, 306, -80], ['sombrilla', 82, 368, 70], ['castillo', 82, 380, 60],
    ],
    far: [['islote', -140, 300, 20, 1.1], ['islote', 330, 470, 110, 1.2], ['arco', -60, 620, 10, 1.2], ['islote', 270, 800, 150, 1.4], ['islote', 340, 160, 60, 0.9]],
    boats: [[230, 140], [250, 330], [-50, 230], [-70, 430]],
    gulls: [[106, 443, 44, 16, 5], [40, 200, 18, 14, 3]],
    nests: [[134, 160], [62, 312], [30, 150]],
    landmark: { file: 'faro', x: 106, y: 443, turn: -40, size: 1.5, sink: 0.3 },
  },
  ballena: {
    props: [
      ['cartel', 86, 40.4, 20, 1.05], ['muelle', 143, 24, 72, 1.2], ['canoa', 149, 34, 20], ['sombrilla', 134, 10, -50], ['palapa', 14, -10, 50], ['sombrilla', 12, -28, 70], ['tablas', 128, 22, -40],
      ['muelle', 168, 151, 58, 1.2], ['canoa', 180, 158, 12], ['palapa', 172, 194, -40], ['sombrilla', 172, 178, -60], ['tablas', 163, 204, -30], ['sombrilla', 73, 188, 40], ['castillo', 74, 174, 40],
    ],
    far: [['arco', 40, 400, 16, 1.2], ['islote', 210, 470, 20, 1.1], ['islote', -130, 260, 90, 1], ['islote', 330, 260, 60, 1.1], ['islote', 60, 680, 150, 1.4]],
    boats: [[230, 280], [-60, 330], [270, 90]],
    gulls: [[110, 110, 24, 18, 4], [150, 240, 20, 14, 3]],
    nests: [[84, 164], [164, 208], [116, -30]],
    landmark: { file: 'ballena', x: 86, y: 92, turn: 100, size: 1, sink: 1.1 },
  },
  puente: {
    props: [
      ['cartel', 81.5, 32, 12, 1.35], ['palapa', 54, -16, 70], ['sombrilla', 57, 2, 60], ['canoa', 60, 16, -20], ['tablas', 53, -32, 60],
      ['sombrilla', 42, 176, 70], ['tablas', 44, 160, 50], ['castillo', 43, 192, 60], ['sombrilla', 118, 200, -70],
      ['palapa', 214, 366, -80], ['sombrilla', 212, 350, -70], ['canoa', 213, 384, 30], ['muelle', 224, 374, 90, 1.4], ['sombrilla', 113, 344, 60], ['castillo', 116, 356, 50],
    ],
    far: [['islote', 300, 560, 20, 1.1], ['arco', 20, 570, 16, 1.2], ['islote', -120, 300, 60, 1], ['islote', 370, 250, 100, 1], ['islote', 130, 780, 150, 1.4]],
    boats: [[250, 180], [-30, 90], [280, 470]],
    gulls: [[110, 284, 22, 18, 5], [40, 90, 18, 14, 3]],
    nests: [[50, 226], [206, 330], [62, -4]],
    landmark: { file: 'puente', x: 92, y: 180, turn: 0, size: 1, sink: 0, spans: [[74, 48, 66, 128], [119, 240, 167, 316]] },
  },
  ruinas: {
    props: [
      ['cartel', 114.6, 33.8, 12, 0.95], ['palapa', 52, 128, 80], ['sombrilla', 49, 114, 80], ['sombrilla', 49, 142, 80], ['castillo', 52, 156, 70], ['canoa', 56, 88, 20],
      ['sombrilla', 189, 132, -80], ['tablas', 186, 144, -70], ['sombrilla', 189, 118, -80], ['canoa', 182, 196, -30], ['muelle', 61, 286, -90, 1.4], ['sombrilla', 68, 274, 60],
    ],
    far: [['islote', -150, 330, 20, 1.1], ['islote', 330, 420, 110, 1.2], ['islote', -20, 560, 150, 1.3], ['islote', -110, 60, 60, 1], ['islote', 340, 160, 60, 0.9]],
    boats: [[-10, 200], [230, 300], [270, 60]],
    gulls: [[60, 210, 20, 18, 4], [104, 356, 38, 14, 4]],
    nests: [[180, 90], [58, 176], [148, 300]],
    // Las columnas salen de `pillars` en sim/holes.ts, porque la pelota rebota en ellas. Acá va lo que está en el mar, detrás del green.
    landmark: { file: 'ruinas', x: 104, y: 372, turn: 0, size: 2.4, sink: 0.4, parts: [['anillo', 104, 372, 3, 2.4], ['columna', 72, 336, 20, 1.2], ['columna_rota', 58, 322, 100, 1.2], ['columna', 138, 338, 200, 1.2], ['columna_rota', 154, 326, -40, 1.2]] },
  },
  feria: {
    props: [
      ['cartel', 53.9, 29.8, 20, 1.35], ['palapa', 9, 98, 75], ['sombrilla', 7, 82, 70], ['sombrilla', 10, 116, 80], ['tablas', 10, 68, 60], ['castillo', 13, 130, 70],
      ['sombrilla', 154, 182, -80], ['castillo', 154, 196, -70], ['canoa', 155, 162, 20], ['canoa', 131, 338, -20],
      ['palapa', 238, 366, -80], ['sombrilla', 238, 382, -80], ['sombrilla', 237, 396, -80], ['muelle', 246, 408, 90, 1.4], ['sombrilla', 30, 470, 70], ['tablas', 32, 484, 60],
    ],
    far: [['islote', -150, 420, 20, 1.1], ['arco', -80, 640, 40, 1.2], ['islote', 370, 560, 110, 1.2], ['islote', 380, 260, 60, 1], ['islote', 180, 820, 150, 1.4]],
    boats: [[40, 330], [270, 270], [-60, 250], [290, 500]],
    gulls: [[92, 300, 24, 18, 4], [90, 520, 44, 18, 4]],
    nests: [[150, 216], [130, 356], [14, 50]],
    landmark: { file: 'feria', x: 37, y: 504, turn: 4, size: 1.35, sink: 0, parts: [['carpa', 92, 514, -4], ['carpa', 106, 516, -14], ['carpa', 120, 511, -24], ['carpa', 72, 512, 10]] },
  },
  // En estos tres, el lugar de la pieza propia va atado a `blocks` en sim/holes.ts: si se mueve una, se mueve la otra.
  castillo: {
    props: [
      ['cartel', 108.3, 27, 32, 1.35], ['palapa', 27, 118, 75], ['sombrilla', 21, 134, 80], ['sombrilla', 19, 180, 80], ['tablas', 28, 104, 60], ['canoa', 21, 214, 20],
      ['sombrilla', 222, 176, -80], ['sombrilla', 219, 196, -80], ['palapa', 216, 214, -80], ['muelle', 236, 150, 90, 1.4], ['canoa', 206, 262, -20], ['sombrilla', 170, 372, -80], ['castillo', 24, 150, 70], ['castillo', 222, 162, -70],
    ],
    far: [['islote', -170, 380, 20, 1.2], ['arco', 340, 560, -30, 1.1], ['islote', 60, 720, 130, 1.4], ['islote', 400, 330, 60, 1], ['islote', -140, 120, 60, 0.9]],
    boats: [[-60, 260], [290, 240], [250, 440]],
    gulls: [[111, 168, 30, 20, 5], [200, 330, 20, 14, 3]],
    nests: [[22, 240], [214, 240], [60, 400]],
    landmark: { file: 'castillo', x: 111, y: 168, turn: 10, size: 1, sink: 0.5, parts: [['balde', 136, 152, -24, 1.6]] },
  },
  arco: {
    props: [
      ['cartel', 95.3, 30.4, 18, 0.95], ['sombrilla', 46, 70, 70], ['palapa', 50, 90, 75], ['canoa', 53, 110, 20], ['sombrilla', 154, 84, -80], ['tablas', 153, 70, -70], ['castillo', 156, 98, -70],
      ['muelle', 197, 216, 90, 1.4], ['sombrilla', 182, 196, -80],
    ],
    far: [['islote', -110, 330, 20, 1.1], ['islote', 330, 330, 110, 1.2], ['islote', -20, 560, 150, 1.3], ['islote', 340, 90, 60, 0.9], ['islote', 250, 640, 40, 1.2]],
    boats: [[10, 220], [250, 160], [230, 420]],
    gulls: [[125, 197, 40, 16, 5], [40, 140, 18, 14, 3]],
    nests: [[156, 60], [72, 218], [50, 50]],
    landmark: { file: 'arco', x: 125.2, y: 196.5, turn: -8.3, size: 1.2, sink: 0.3 },
  },
  molino: {
    props: [
      ['cartel', 141.5, 29.5, 20, 1.35], ['palapa', 98, 140, 75], ['sombrilla', 97, 124, 70], ['sombrilla', 99, 158, 75], ['canoa', 98, 178, 15], ['sombrilla', 233, 184, -80], ['castillo', 233, 198, -80], ['tablas', 233, 170, -70],
      ['sombrilla', 6, 340, 80], ['palapa', 10, 356, 80], ['canoa', 118, 338, -30], ['muelle', 243, 216, 90, 1.4],
    ],
    far: [['islote', -190, 330, 20, 1.2], ['arco', 380, 420, -40, 1.2], ['islote', 330, 640, 110, 1.3], ['islote', -110, 620, 150, 1.2], ['islote', -60, 100, 60, 1]],
    boats: [[190, 350], [10, 200], [300, 300], [-60, 460]],
    gulls: [[98, 472, 50, 20, 4], [200, 330, 26, 16, 4]],
    nests: [[92, 110], [232, 140], [196, 460]],
    landmark: { file: 'molino', x: 98, y: 472, turn: 12, size: 1.5, sink: 0.4, kites: [[234, 206, 32], [230, 150, 26], [8, 372, 30]] },
  },
  casa: {
    props: [
      ['cartel', 171.4, 29.4, 14, 1.35], ['palapa', 252, 128, -80], ['sombrilla', 250, 112, -80], ['sombrilla', 252, 146, -80], ['tablas', 250, 98, -70], ['canoa', 256, 164, -10],
      ['sombrilla', 220, 268, -60], ['castillo', 230, 252, -60], ['muelle', 67, 170, -60, 1.4], ['canoa', 70, 198, 40], ['sombrilla', -44, 330, 60],
    ],
    far: [['islote', -120, 160, 40, 1.1], ['arco', -160, 440, 60, 1.2], ['islote', 60, 560, 130, 1.3], ['islote', 380, 380, 80, 1.1], ['islote', 20, -60, 20, 0.9]],
    boats: [[30, 190], [-40, 120], [310, 240], [120, 440]],
    gulls: [[116, 200, 34, 18, 5], [-10, 380, 22, 16, 3]],
    nests: [[100, 130], [254, 190], [-50, 300]],
    landmark: { file: 'casa', x: 116, y: 200, turn: 20, size: 1.6, sink: 0.5 },
  },
  caracola: {
    props: [
      ['cartel', 83.4, 31.2, 12, 1.35], ['sombrilla', 30, 60, 70], ['sombrilla', 34, 78, 75], ['palapa', 36, 98, 75], ['castillo', 40, 112, 60], ['castillo', 158, 74, -60], ['canoa', 170, 90, -20],
      ['sombrilla', 186, 176, -80], ['tablas', 184, 160, -70], ['muelle', 208, 130, 90, 1.4], ['castillo', 78, 170, 50], ['sombrilla', 30, 228, 80],
    ],
    far: [['islote', -110, 300, 20, 1.2], ['arco', 300, 360, -40, 1.2], ['islote', 60, 460, 130, 1.4], ['islote', 330, 120, 60, 1], ['islote', 190, 560, 10, 1.1]],
    boats: [[-20, 160], [240, 260], [90, 360]],
    gulls: [[143, 190, 26, 16, 5], [40, 230, 18, 14, 4]],
    nests: [[60, 90], [170, 200], [120, 60], [70, 236]],
    landmark: { file: 'caracola', x: 148, y: 196, turn: -14, size: 1.7, sink: 0.3, parts: [['almeja', 62, 132, 30, 1.15], ['almeja', 148, 122, -36, 0.95], ['almeja', 82, 208, 22, 0.95]] },
  },
  fosil: {
    props: [
      ['cartel', 113.4, 27.4, 14, 1.35], ['sombrilla', 13, 200, 80], ['palapa', 14, 218, 80], ['sombrilla', 13, 236, 80], ['canoa', 14, 150, 10], ['sombrilla', 255, 180, -80], ['castillo', 256, 194, -80], ['tablas', 255, 166, -70],
      ['muelle', 273, 236, 90, 1.4], ['sombrilla', 226, 384, -70], ['canoa', 216, 408, -30],
    ],
    far: [['islote', -190, 300, 20, 1.2], ['arco', 400, 460, -40, 1.2], ['islote', 300, 660, 110, 1.3], ['islote', -120, 620, 150, 1.2], ['islote', -110, 60, 60, 1]],
    boats: [[-50, 280], [330, 300], [290, 80], [-20, 480]],
    gulls: [[122, 232, 34, 20, 5], [200, 420, 26, 16, 4]],
    nests: [[24, 280], [250, 300], [170, 480]],
    landmark: { file: 'fosil', x: 159, y: 290, turn: 12, size: 1.65, sink: 0.5, parts: [['craneo', 128, 232, 0, 2]] },
  },
  pulpo: {
    props: [
      ['cartel', 51.2, 28.8, 14, 1.35], ['sombrilla', 6, 130, 80], ['sombrilla', 6, 148, 80], ['palapa', 14, 214, 80], ['tablas', 8, 116, 60], ['canoa', 30, 262, 40], ['castillo', 88, 128, -50],
      ['muelle', 58, 304, 180, 1.4], ['sombrilla', 200, 320, -20], ['castillo', 176, 217, 30], ['sombrilla', 261, 174, -80], ['canoa', 268, 224, -20],
    ],
    far: [['islote', -140, 260, 20, 1.2], ['arco', 330, 60, 60, 1.2], ['islote', 120, 520, 130, 1.4], ['islote', 400, 300, 60, 1.1], ['islote', 250, -40, 40, 1]],
    boats: [[-60, 120], [330, 180], [190, 20], [280, 400]],
    gulls: [[120, 176, 30, 20, 5], [222, 230, 20, 14, 3]],
    nests: [[92, 160], [150, 222], [10, 180]],
    landmark: {
      file: 'pulpo', x: 115, y: 190, turn: -18, size: 1.75, sink: 0.8,
      parts: [['tentaculo', 109, 122, 10, 1.15], ['tentaculo', 132, 104, 200, 0.95], ['tentaculo', 146, 142, -30, 1.3], ['tentaculo', 170, 122, 170, 1.05], ['tentaculo', 170, 170, 20, 1.15]],
    },
  },
  globos: {
    props: [
      ['cartel', 118.8, 31.4, 14, 1.35], ['sombrilla', 0, 200, 60], ['sombrilla', -2, 218, 80], ['palapa', 30, 184, 40], ['castillo', 48, 172, 40], ['sombrilla', 254, 200, -60], ['sombrilla', 256, 218, -80], ['palapa', 222, 184, -40],
      ['tablas', 206, 170, -40], ['canoa', 60, 246, 70], ['canoa', 196, 246, -70], ['muelle', 128, 268, 180, 1.4],
    ],
    far: [['islote', -110, 330, 20, 1.1], ['arco', 380, 380, -40, 1.2], ['islote', 60, 520, 130, 1.4], ['islote', 300, 80, 60, 1], ['islote', 210, 620, 10, 1.2]],
    boats: [[20, 120], [240, 110], [90, 340], [330, 260]],
    gulls: [[70, 160, 26, 18, 4], [190, 260, 24, 16, 4]],
    nests: [[30, 236], [220, 236], [88, 170]],
    landmark: { file: 'globos', x: 126, y: 200, turn: 0, size: 1, sink: 0, kites: [[98, 146, 25], [164, 176, 32], [58, 170, 38], [214, 206, 24], [104, 300, 44], [146, 262, 20], [-30, 290, 44], [276, 330, 52]] },
  },
  tortuga: {
    props: [
      ['cartel', 141.4, 17.4, 14, 1.35], ['sombrilla', 41, 196, 80], ['palapa', 40, 214, 80], ['sombrilla', 41, 232, 80], ['tablas', 46, 252, 60], ['sombrilla', 259, 196, -80], ['palapa', 260, 214, -80], ['sombrilla', 259, 232, -80],
      ['canoa', 252, 256, -20], ['castillo', 256, 180, -70], ['castillo', 44, 180, 70], ['muelle', 86, 496, -90, 1.4], ['sombrilla', 208, 512, -80], ['sombrilla', 96, 520, 80], ['canoa', 204, 474, -10],
    ],
    far: [['islote', -190, 330, 20, 1.2], ['arco', 440, 480, -40, 1.2], ['islote', 330, 690, 110, 1.3], ['islote', -60, 700, 150, 1.2], ['islote', 420, 140, 60, 1]],
    boats: [[60, 440], [250, 440], [380, 260], [-80, 200]],
    gulls: [[150, 533, 34, 20, 5], [240, 330, 22, 16, 4], [40, 90, 20, 14, 3]],
    nests: [[60, 300], [240, 300], [120, 540], [184, 540]],
    landmark: { file: 'club', x: 150, y: 534, turn: 0, size: 1.6, sink: 0.5, kites: [[92, 540, 30], [208, 540, 34], [250, 176, 28]] },
  },
};
const PLAIN: Scene = { props: [], far: [['islote', 280, 480, 20, 1], ['arco', -120, 520, 24, 1.1]], boats: [[240, 400]], gulls: [[60, 380, 22, 18, 4]], nests: [] };
export const sceneOf = (id: string): Scene => SCENES[id] ?? PLAIN; // un Hoyo sin escena propia igual tiene fondo
