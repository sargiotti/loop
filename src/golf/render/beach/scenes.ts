// Qué tiene de propio cada Hoyo, en yardas y visto de arriba igual que `sim/holes.ts` (x a la derecha, y hacia la bandera). `turn` en grados:
// 0 mira a la salida, 90 a la derecha. Todo queda lejos de la línea de juego: nada de esto choca con la pelota.
export type Prop = readonly [piece: string, x: number, y: number, turn: number, size?: number];
export interface Landmark {
  file: 'isla-tortuga' | 'galeon' | 'cascada' | 'palafito' | 'faro' | 'ballena';
  x: number; y: number; turn: number; size: number;
  sink: number; // m por debajo del mar, o del suelo si está en tierra
  more?: readonly (readonly [x: number, y: number, turn: number, size?: number])[]; // otras iguales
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
      ['cartel', 82.8, 210.6, 12, 0.95], ['sombrilla', 66, 214, 20], ['tablas', 112, 188, -30], ['palapa', 218, 380, -50], ['sombrilla', 206, 372, -30], ['castillo', 196, 368, -20], ['canoa', 246, 384, -60], ['muelle', 160, 340, 0, 1.3], ['sombrilla', 232, 372, -40],
    ],
    far: [['islote', 10, 470, 60, 0.9], ['arco', 330, 560, -20, 1.2], ['islote', 40, 700, 10, 1.4], ['islote', -120, 300, 90, 1]],
    boats: [[20, 390], [260, 300], [210, 620]],
    gulls: [[98, 440, 26, 15, 5], [180, 300, 16, 14, 3]],
    nests: [[96, 340], [200, 362]],
    landmark: { file: 'galeon', x: 90, y: 452, turn: 62, size: 1, sink: 1.6 },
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
};
const PLAIN: Scene = { props: [], far: [['islote', 280, 480, 20, 1], ['arco', -120, 520, 24, 1.1]], boats: [[240, 400]], gulls: [[60, 380, 22, 18, 4]], nests: [] };
export const sceneOf = (id: string): Scene => SCENES[id] ?? PLAIN; // un Hoyo sin escena propia igual tiene fondo
