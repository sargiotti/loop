// Qué tiene de propio cada Hoyo, en yardas y visto de arriba igual que `sim/holes.ts` (x a la derecha, y hacia la bandera). `turn` en grados:
// 0 mira a la salida, 90 a la derecha. Todo queda lejos de la línea de juego: nada de esto choca con la pelota.
export type Prop = readonly [piece: string, x: number, y: number, turn: number, size?: number];
export interface Landmark { file: 'isla-tortuga' | 'galeon' | 'cascada'; x: number; y: number; turn: number; size: number; sink: number }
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
};
const PLAIN: Scene = { props: [], far: [['islote', 280, 480, 20, 1], ['arco', -120, 520, 24, 1.1]], boats: [[240, 400]], gulls: [[60, 380, 22, 18, 4]], nests: [] };
export const sceneOf = (id: string): Scene => SCENES[id] ?? PLAIN; // un Hoyo sin escena propia igual tiene fondo
