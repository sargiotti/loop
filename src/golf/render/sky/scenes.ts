// Qué tiene de propio cada Hoyo de Jardines del Cielo, en yardas y visto de arriba. Las islas del fondo, las nubes, los aros, las arboledas y el cartel se arman solos.
import type { Shape } from '../../sim/hole';
import type { Prop } from '../beach/scenes';

export interface SkyScene {
  hour: number; // 0 amanece, 0,5 pleno día, 1 tarde dorada. Va subiendo del Hoyo 1 al 18
  sun: number; // de qué lado está el sol: grados hacia la izquierda desde la dirección del tiro
  pink: number; // cuántos de los árboles son cerezos: 0 selva, 1 todos en flor
  props: readonly Prop[]; // columna, columna_rota, piedra1, piedra2, templo, casa, portal, cabeza, campana, cubo, pajaro, zorro, fuente, maceta, topiario, muro
  own?: { file: string; at: readonly (readonly [piece: string, x: number, y: number, turn: number, size?: number, tilt?: number, high?: number])[] }; // piezas propias. `tilt`: grados hacia adelante; `high`: altura del pie en m
  roads?: readonly Shape[]; // calzadas y plazas antiguas, de losas
  falls?: readonly (readonly [x: number, y: number, turn: number, wide: number])[]; // cascadas que caen al vacío desde el borde de la isla; `turn`: hacia dónde
  isles?: readonly (readonly [x: number, y: number, r: number, h: number, what?: 'templo' | 'ciudad' | 'campana' | 'cabeza' | 'bosque' | 'portal'])[]; // islas vecinas puestas a mano; `h`: m
  stalk?: readonly [x: number, y: number, r: number]; // el tallo gigante
  boat?: boolean; // un barquito que navega las nubes
  ark?: readonly [x: number, y: number, high: number, wideX: number, wideY: number]; // el arca de oro que vuela en redondo: centro, altura y radios
}
const pair = (piece: string, at: readonly (readonly [x: number, y: number])[], turn = 0, size = 1): Prop[] => at.map(([x, y]) => [piece, x, y, turn, size]);
const PLAIN: SkyScene = { hour: 0.5, sun: -50, pink: 0.4, props: [] };
export const SKY_SCENES: Record<string, SkyScene> = {
  umbral: { // la puerta de entrada
    hour: 0.08, sun: 42, pink: 0.85,
    props: [['portal', 100, 47, 0, 1], ...pair('maceta', [[92, 38], [108, 38]]), ['fuente', 112, 86, 0, 1], ...pair('topiario', [[104, 78], [120, 78], [104, 94], [120, 94]]), ['templo', 152, 384, 0, 0.85], ...pair('columna', [[126, 366], [178, 352]]), ['columna_rota', 186, 336, 40], ['muro', 120, 306, 60], ['zorro', 112, 34, 200]],
    roads: [{ tube: [[116, 28, 1.6], [101, 44, 2.6], [102, 64, 2.4], [112, 80, 2.4]] }, { oval: [112, 86, 11, 11, 0] }, { tube: [[152, 372, 3], [168, 360, 2.2], [178, 342, 2]] }],
    falls: [[128, 300, 120, 3.4]], isles: [[-20, 330, 34, 104, 'ciudad'], [250, 230, 30, 96, 'cabeza'], [190, 70, 20, 84, 'bosque']], stalk: [330, 560, 15], boat: true,
  },
  anfiteatro: { // el teatro
    hour: 0.13, sun: -40, pink: 0.7,
    props: [...pair('columna', [[47, 190], [50, 210], [63, 235], [96, 249], [116, 250], [144, 243], [162, 222]], 0, 1.1), ['columna_rota', 76, 243, 30, 1.1], ['columna_rota', 135, 246, 200, 1.1], ['maceta', 90, 30, 0], ['maceta', 110, 30, 0], ['topiario', 86, 6, 0], ['muro', 78, 172, 20, 0.8]],
    roads: [{ tube: [[90, -16, 2], [96, 0, 2.2], [98, 12, 2]] }], falls: [[150, 176, 100, 3]],
    isles: [[220, 210, 30, 92, 'templo'], [-30, 240, 28, 78, 'ciudad'], [180, 90, 16, 70, 'portal']], stalk: [-140, 560, 14],
  },
  senda: { // la montaña y su sendero
    hour: 0.19, sun: -126, pink: 0.45,
    props: [['fuente', 142, 74, 0], ...pair('topiario', [[133, 66], [151, 66], [133, 82], [151, 82]]), ['templo', 126, 366, 0, 0.75], ...pair('columna', [[102, 346], [151, 350]]), ['cubo', 168, 292, 20, 1], ['zorro', 90, 318, 170], ['muro', 78, 66, -16], ['columna', 176, 292, 0], ['columna_rota', 90, 300, 40], ['pajaro', 126, 26, 0]],
    roads: [{ tube: [[118, 30, 1.6], [128, 52, 2.2], [138, 66, 2.4]] }, { oval: [142, 74, 11, 11, 0] }, { tube: [[126, 354, 2.6], [108, 346, 2], [94, 330, 2], [90, 306, 1.8]] }],
    falls: [[196, 236, 80, 3], [20, 180, -90, 3]], isles: [[-60, 260, 30, 86, 'ciudad'], [270, 330, 34, 92, 'campana']], stalk: [-110, 640, 15], boat: true,
  },
  coloso: { // la diosa que cuida el paso
    hour: 0.24, sun: 124, pink: 0.6,
    props: [...pair('columna', [[132, 84], [146, 84], [143, 124], [154, 122], [146, 164], [159, 164]]), ...pair('maceta', [[136, 60], [146, 60], [144, 104], [149, 102], [147, 144], [157, 144], [140, 196], [153, 196]]), ['columna_rota', 140, 210, 30, 0.8], ['templo', 122, 384, 0, 0.6], ['muro', 194, 286, -60], ['casa', 206, 238, -80, 0.9], ['casa', 208, 120, -110, 0.9]],
    own: { file: 'cielo-coloso', at: [['coloso', 140, 262, 0, 0.92]] },
    roads: [{ tube: [[130, 34, 1.8], [139, 70, 2.6], [148, 114, 2.8], [153, 160, 2.8], [147, 204, 2.6], [141, 244, 2.4]] }],
    falls: [[118, 250, -70, 3.2], [150, 320, 40, 3]], isles: [[10, 330, 26, 100, 'templo'], [300, 230, 34, 84, 'ciudad'], [20, 90, 20, 82, 'bosque']],
  },
  columnas: { // el tobogán
    hour: 0.3, sun: -52, pink: 0.5,
    props: [['fuente', 146, 146, 0], ...pair('topiario', [[138, 138], [154, 138], [138, 154], [154, 154]]), ...pair('columna', [[102, 236], [138, 236], [102, 316], [143, 312]]), ['columna_rota', 150, 214, 40], ['muro', 62, 142, 40], ['templo', 122, 380, 0, 0.7], ['casa', 152, 178, -70, 0.9], ['maceta', 98, 34, 0], ['maceta', 122, 34, 0], ['zorro', 142, 230, 220]],
    roads: [{ tube: [[118, 34, 1.6], [130, 70, 2.2], [142, 116, 2.4], [146, 136, 2.4]] }, { oval: [146, 146, 11, 11, 0] }, { tube: [[146, 156, 2.4], [144, 190, 2.2], [138, 226, 2]] }],
    falls: [[160, 200, 90, 3.4], [84, 330, -90, 3]], isles: [[230, 290, 30, 78, 'ciudad'], [20, 320, 26, 72, 'cabeza']], boat: true,
  },
  cascadas: { // las tres terrazas
    hour: 0.35, sun: 50, pink: 0.35,
    props: [['casa', 94, 128, -60, 0.95], ['casa', 100, 164, -80, 0.95], ['fuente', 90, 96, 0, 0.9], ...pair('maceta', [[82, 88], [96, 87], [82, 104], [98, 104]]), ['portal', 72, 74, -10, 0.9], ['casa', 182, 366, 70, 0.95], ['casa', 182, 326, 100, 0.95], ...pair('columna', [[130, 470], [172, 466]]), ['columna_rota', 186, 502, 100], ['muro', 122, 474, 70, 0.9], ['topiario', 172, 520, 0], ['cubo', 184, 398, 30]],
    roads: [{ tube: [[62, 34, 1.6], [72, 66, 2.6], [84, 90, 2.4]] }, { oval: [90, 96, 10, 10, 0] }, { tube: [[92, 106, 2.2], [88, 140, 2.2], [92, 176, 2]] }, { tube: [[176, 312, 2], [174, 344, 2.2], [178, 378, 2]] }],
    falls: [[146, 262, 75, 5], [120, 256, 150, 3.4], [184, 290, -90, 4], [196, 424, -20, 5], [212, 410, 20, 3], [150, 452, 170, 4]], isles: [[290, 230, 30, 88, 'ciudad'], [40, 400, 30, 76, 'templo'], [270, 500, 26, 80, 'cabeza']],
  },
  nidal: { // el pajarraco y sus huevos
    hour: 0.4, sun: -46, pink: 0.3,
    props: [['pajaro', 153, 188, 0, 3.4], ['pajaro', 160, 176, 0, 1.6], ['columna', 90, 202, 0], ['columna_rota', 98, 216, 60], ['muro', 122, 216, -10, 0.8], ['maceta', 90, 30, 0], ['maceta', 110, 30, 0], ['zorro', 60, 158, 150]],
    own: { file: 'cielo-nido', at: [['nido', 148, 174, 20, 1.2]] },
    roads: [{ tube: [[96, -20, 2], [100, -4, 2.2], [100, 10, 2]] }], falls: [[142, 160, 160, 3], [84, 172, -140, 3]],
    isles: [[230, 200, 28, 96, 'portal'], [-20, 230, 26, 84, 'cabeza'], [10, 80, 16, 72, 'bosque']], stalk: [250, 620, 15],
  },
  acueducto: { // el agua de los dioses
    hour: 0.45, sun: 48, pink: 0.3,
    props: [['fuente', 126, 88, 0], ...pair('topiario', [[118, 80], [134, 80], [118, 96], [132, 97]]), ['templo', 104, 430, 6, 0.75], ...pair('columna', [[90, 384], [142, 404]]), ['muro', 98, 130, 30, 0.9], ['columna_rota', 74, 264, 20], ['columna_rota', 150, 252, 60], ['maceta', 102, 34, 0], ['maceta', 122, 34, 0]],
    roads: [{ tube: [[118, 32, 1.6], [122, 58, 2.2], [125, 78, 2.4]] }, { oval: [126, 88, 11, 11, 0] }, { tube: [[118, 94, 2.2], [104, 122, 2.2], [98, 150, 2]] }, { tube: [[104, 418, 2.6], [92, 404, 2.2], [92, 384, 2]] }],
    falls: [[96, 186, 100, 4], [118, 318, -90, 4], [152, 260, 160, 3]], isles: [[230, 200, 30, 88, 'ciudad'], [20, 340, 30, 80, 'templo']], boat: true,
  },
  ciudad: { // la ciudad perdida
    hour: 0.5, sun: -118, pink: 0.45,
    props: [
      ['casa', 32, 170, 80], ['casa', 28, 214, 90], ['casa', 44, 262, 110], ['casa', 94, 232, -80], ['casa', 132, 232, -90], ['casa', 140, 268, -100], ['casa', 70, 288, 170], ['casa', 166, 306, -90], ['casa', 136, 196, -90],
      ['portal', 86, 86, 0, 1.05], ['fuente', 116, 262, 0], ['templo', 150, 396, 0, 0.8], ...pair('maceta', [[74, 82], [98, 82], [117, 128], [117, 160], [117, 196], [108, 250], [124, 250], [108, 274], [124, 274]]), ...pair('topiario', [[38, 188], [34, 236], [56, 274]]), ...pair('columna', [[124, 382], [168, 384]]), ['zorro', 128, 250, 210], ['cubo', 176, 254, 30, 0.8],
    ],
    roads: [{ tube: [[100, 34, 1.8], [90, 62, 2.6], [86, 92, 3]] }, { tube: [[112, 100, 2.2], [122, 130, 2.6], [124, 180, 2.8], [118, 226, 2.8], [116, 262, 3], [122, 300, 2.4]] }, { oval: [116, 262, 12, 12, 0] }, { tube: [[42, 156, 2], [40, 190, 2.2], [38, 236, 2.2], [54, 268, 2]] }, { tube: [[122, 262, 2.2], [140, 254, 2], [146, 232, 2], [142, 212, 2]] }],
    falls: [[24, 240, -90, 3.4], [150, 160, 90, 3]], isles: [[290, 300, 38, 96, 'ciudad'], [-70, 300, 34, 100, 'ciudad'], [260, 140, 24, 80, 'campana']],
  },
  islotes: { // de isla en isla
    hour: 0.55, sun: 52, pink: 0.55,
    props: [...pair('columna', [[38, 190], [88, 224]]), ['columna_rota', 82, 180, 30, 0.8], ['portal', 208, 366, -60, 0.8], ['fuente', 166, 402, 0, 0.8], ['cubo', 40, 402, 20], ...pair('columna', [[78, 556], [96, 568], [134, 568], [145, 562]]), ['columna_rota', 115, 571, 20], ['cabeza', 84, 512, 20, 0.7], ['maceta', 120, 30, 0], ['maceta', 140, 30, 0], ['zorro', 60, 424, 200], ['muro', 144, 512, -30, 0.8]],
    roads: [{ tube: [[124, -20, 2], [130, -4, 2.2], [130, 10, 2]] }, { tube: [[166, 402, 6], [190, 404, 2], [208, 386, 2], [208, 368, 3]] }],
    falls: [[92, 200, 80, 2.6], [216, 350, 60, 3], [80, 510, -120, 3]], isles: [[270, 470, 28, 92, 'ciudad'], [-50, 320, 26, 96, 'templo'], [250, 210, 20, 84, 'bosque']], stalk: [-160, 760, 15], boat: true,
  },
  laberinto: { // los jardines cerrados
    hour: 0.6, sun: -122, pink: 0.6,
    props: [['cabeza', 118, 142, 0, 1], ...pair('topiario', [[106, 134], [130, 134], [104, 152], [132, 152], [78, 196], [158, 196], [40, 252], [196, 246], [62, 284], [180, 280], [96, 330], [142, 330]]), ['fuente', 62, 272, 0], ['fuente', 176, 268, 0], ...pair('maceta', [[54, 264], [70, 264], [168, 260], [184, 260]]), ['templo', 120, 394, 0, 0.75], ['zorro', 178, 306, 200]],
    roads: [{ tube: [[118, 40, 2], [118, 80, 2.6], [118, 122, 2.8]] }, { oval: [118, 142, 14, 13, 0] }, { oval: [62, 272, 10, 10, 0] }, { oval: [176, 268, 10, 10, 0] }, { tube: [[62, 280, 2], [80, 312, 2.2], [100, 334, 2]] }, { tube: [[176, 276, 2], [160, 316, 2.2], [140, 334, 2]] }],
    falls: [[30, 220, -90, 3], [206, 220, 90, 3]], isles: [[310, 260, 32, 92, 'templo'], [-80, 280, 32, 86, 'ciudad']],
  },
  gnomon: { // el reloj de sol
    hour: 0.65, sun: 118, pink: 0.5,
    props: [['columna', 108, 226, 0], ['columna_rota', 130, 233, 30, 0.7], ['columna', 150, 228, 0, 0.9], ...pair('maceta', [[90, 50], [110, 50], [92, 180], [75, 181]]), ['cubo', 46, 134, 20], ['muro', 48, 158, 40, 0.7], ['topiario', 80, 150, 0], ['pajaro', 93, 199, 0]],
    own: { file: 'cielo-reloj', at: [['gnomon', 112.8, 148.8, 45, 1]] },
    roads: [{ tube: [[96, 0, 2], [100, 14, 2.2], [100, 28, 2]] }], falls: [[118, 200, 180, 3], [42, 150, -90, 2.4]],
    isles: [[220, 150, 28, 92, 'ciudad'], [-30, 230, 24, 88, 'portal'], [210, 290, 26, 100, 'templo']], boat: true,
  },
  tallo: { // el tallo que sube al cielo
    hour: 0.7, sun: -46, pink: 0.25,
    props: [['fuente', 84, 100, 0, 0.9], ...pair('topiario', [[76, 92], [90, 92]]), ['casa', 82, 134, -80, 0.9], ['muro', 108, 224, -40, 0.7], ...pair('columna', [[244, 156], [234, 196], [206, 142]]), ['columna_rota', 246, 206, 40], ['cabeza', 228, 138, -30, 0.7], ['maceta', 50, 34, 0], ['maceta', 70, 34, 0], ['zorro', 140, 166, 160], ['cubo', 158, 190, 10, 0.9]],
    roads: [{ tube: [[66, 32, 1.6], [76, 62, 2.2], [83, 90, 2.4]] }, { oval: [84, 100, 10, 10, 0] }, { tube: [[84, 110, 2], [80, 150, 2], [94, 196, 2], [124, 236, 2], [160, 240, 2], [188, 214, 2], [200, 186, 2]] }],
    falls: [[180, 232, -160, 3.4], [92, 176, 90, 3]], isles: [[300, 300, 30, 96, 'ciudad'], [270, 60, 26, 82, 'templo']], stalk: [148, 178, 8.1],
  },
  trenza: { // la serpiente de la garganta
    hour: 0.75, sun: 48, pink: 0.35,
    props: [['portal', 118, 72, 14, 1], ['fuente', 96, 98, 0], ...pair('topiario', [[88, 90], [104, 90], [88, 106], [104, 106]]), ['casa', 176, 66, -60, 0.95], ['casa', 134, 316, 30, 0.95], ['muro', 62, 268, 60], ...pair('columna', [[178, 402], [194, 408], [150, 460], [168, 464]]), ['templo', 100, 584, 0, 0.7], ['casa', 60, 340, 80, 0.95], ['casa', 60, 392, 90, 0.95], ['cabeza', 140, 500, -20, 0.8], ['columna_rota', 126, 470, 60], ['cubo', 58, 300, 20], ['zorro', 152, 340, 190]],
    own: { file: 'cielo-serpiente', at: [['serpiente', 146, 214, -10, 0.95]] },
    roads: [{ tube: [[126, 36, 1.8], [119, 66, 2.8], [104, 90, 2.4]] }, { oval: [96, 98, 11, 11, 0] }, { tube: [[160, 462, 3], [146, 484, 2.4], [130, 512, 2.2], [130, 548, 2], [110, 570, 2.4]] }, { tube: [[58, 270, 2], [68, 320, 2.2], [68, 380, 2.2], [72, 424, 2]] }],
    falls: [[158, 214, 80, 3.4], [120, 318, -100, 3.4], [66, 146, 200, 3.4], [76, 320, 90, 3]], isles: [[310, 220, 32, 98, 'ciudad'], [-60, 260, 32, 104, 'templo'], [280, 500, 28, 84, 'campana']],
  },
  nubes: { // el valle colgado
    hour: 0.81, sun: -54, pink: 0.6,
    props: [['fuente', 104, 100, 0, 0.9], ...pair('topiario', [[96, 92], [112, 92]]), ['casa', 98, 128, -70, 0.9], ['templo', 170, 316, 0, 0.65], ...pair('columna', [[138, 304], [186, 280]]), ['columna_rota', 194, 288, 80], ['maceta', 110, 34, 0], ['maceta', 130, 34, 0], ['zorro', 120, 254, 180], ['pajaro', 88, 176, 0, 1.4]],
    roads: [{ tube: [[116, 34, 1.6], [110, 62, 2.2], [105, 90, 2.4]] }, { oval: [104, 100, 10, 10, 0] }, { tube: [[170, 304, 2.6], [180, 288, 2]] }],
    falls: [[108, 236, 130, 3.4], [104, 170, 90, 3]], isles: [[260, 190, 30, 96, 'ciudad'], [-60, 200, 30, 92, 'cabeza'], [230, 370, 28, 98, 'portal']], boat: true,
  },
  dormido: { // el dios dormido
    hour: 0.87, sun: 128, pink: 0.45,
    props: [...pair('columna', [[84, 46], [116, 46]]), ['columna_rota', 48, 190, 60], ['muro', 52, 222, 40, 0.9], ['columna', 170, 226, 0], ['maceta', 90, 32, 0], ['maceta', 110, 32, 0], ['zorro', 124, 204, 170]],
    own: { file: 'cielo-dormido', at: [['dormido', 100, 138.5, 0, 1, -14, 65], ['mano', 159, 197, 0, 0.9]] },
    roads: [{ tube: [[96, -24, 2], [100, -6, 2.4], [100, 10, 2]] }], falls: [[46, 160, -110, 3.4], [176, 170, 120, 3.4]],
    isles: [[250, 230, 32, 90, 'ciudad'], [-60, 210, 30, 84, 'templo']], stalk: [-170, 520, 15],
  },
  torre: { // la torre y el arca de oro
    hour: 0.93, sun: -104, pink: 0.4,
    props: [
      ...Array.from({ length: 11 }, (_, i): Prop => { // corona de columnas en la punta de la torre
        const a = ((i * 360) / 11 + 14) * (Math.PI / 180);
        return [i % 4 === 2 ? 'columna_rota' : 'columna', 150 + 25 * Math.sin(a), 214 + 24 * Math.cos(a), i * 33, 1.05];
      }),
      ['fuente', 64, 86, 0], ...pair('topiario', [[56, 78], [72, 78]]), ['casa', 56, 122, -80, 0.8], ['casa', 58, 172, -80, 0.8], ['casa', 300, 262, -80, 0.95], ...pair('columna', [[252, 246], [298, 240]]), ['maceta', 34, 34, 0], ['maceta', 54, 34, 0], ['zorro', 116, 78, 200], ['cubo', 262, 232, 20],
    ],
    roads: [{ tube: [[50, 32, 1.6], [58, 56, 2.2], [63, 78, 2.4]] }, { oval: [64, 86, 11, 11, 0] }, { tube: [[60, 96, 2], [48, 128, 1.8], [50, 176, 1.8], [62, 214, 1.8]] }],
    falls: [[70, 200, 90, 4], [120, 312, 170, 4], [222, 286, -140, 4]], isles: [[340, 120, 34, 88, 'ciudad'], [270, 120, 22, 78, 'cabeza'], [-90, 330, 32, 104, 'templo']], ark: [150, 520, 150, 260, 120],
  },
  campana: { // la campana de oro
    hour: 1, sun: 40, pink: 0.55,
    props: [
      ['campana', 144, 446, 0, 0.95], ...pair('columna', [[112, 392], [174, 392], [108, 420], [180, 414]], 0, 1.1), ...pair('maceta', [[124, 396], [160, 396], [118, 434], [166, 434]], 0, 1.2), ['fuente', 104, 74, 0], ...pair('topiario', [[96, 66], [112, 66], [96, 82], [112, 82]]), ['cabeza', 108, 352, 30, 0.8], ['cabeza', 158, 350, -30, 0.8],
      ['casa', 30, 160, 80, 0.95], ['casa', 26, 262, 100, 0.95], ['muro', 54, 296, 50], ['zorro', 150, 436, 180], ['columna_rota', 94, 340, 30], ['maceta', 120, 34, 0], ['maceta', 140, 34, 0],
    ],
    roads: [{ tube: [[124, 34, 1.6], [114, 52, 2.2], [106, 66, 2.4]] }, { oval: [104, 74, 11, 11, 0] }, { tube: [[108, 352, 2.4], [112, 376, 2.2], [114, 400, 2]] }, { tube: [[158, 350, 2.4], [168, 376, 2.2], [170, 400, 2]] }],
    falls: [[104, 230, 80, 4], [184, 380, 90, 4], [6, 200, -90, 3]], isles: [[260, 330, 36, 104, 'ciudad'], [-70, 330, 34, 96, 'ciudad'], [230, 180, 22, 84, 'portal']], stalk: [360, 760, 16], ark: [130, 640, 150, 230, 110], boat: true,
  },
};
export const skyScene = (id: string): SkyScene => SKY_SCENES[id] ?? PLAIN;
