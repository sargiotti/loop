// La luz del Cañón de los Faroles (G-19). El sol va bajando a lo largo de los 18 Hoyos: `dusk` 0 = tarde dorada, 0,5 = atardecer, 1 = primera hora de la noche.
import * as THREE from 'three';
import { LOOKS } from '../../../render/light-pass';
import type { Stage } from '../stage';
import { SUN } from '../beach/kit';

const at = (list: readonly number[], k: number, out = new THREE.Color()): THREE.Color => {
  const u = Math.max(0, Math.min(1, k)) * (list.length - 1);
  const i = Math.min(list.length - 2, Math.floor(u));
  return out.set(list[i]).lerp(new THREE.Color(list[i + 1]), u - i);
};
const num = (list: readonly number[], k: number): number => {
  const u = Math.max(0, Math.min(1, k)) * (list.length - 1);
  const i = Math.min(list.length - 2, Math.floor(u));
  return list[i] + (list[i + 1] - list[i]) * (u - i);
};
// Colores del cielo: de arriba hacia el horizonte, y los tres tonos de las nubes.
export const HOURS = {
  zenith: [0x3f6fcf, 0x4450b0, 0x242462], high: [0x8f9fe0, 0x9a70c4, 0x54429a], low: [0xffc6a0, 0xff9a86, 0xd0649a], horizon: [0xffe6a8, 0xffd088, 0xffa07c], sun: [0xfff2c4, 0xffe9a8, 0xffc890],
  cloudLit: [0xffeedc, 0xffcdb6, 0xf89c98], cloudMid: [0xf4c0c8, 0xee98a8, 0xac639e], cloudDark: [0xb49cd2, 0x9c70b8, 0x574690],
} as const;
export const hour = (name: keyof typeof HOURS, dusk: number): THREE.Color => at(HOURS[name], dusk);
export const lampPower = (dusk: number): number => num([0.75, 1, 1.35], dusk);

export function canyonStage(dusk: number, sunTurn: number, sky: THREE.Mesh): Stage {
  // `sunTurn`: de qué lado está el sol, en grados desde la dirección del tiro hacia la izquierda.
  const [a, high] = [(sunTurn * Math.PI) / 180, num([0.68, 0.6, 0.62], dusk)];
  const flat = Math.sqrt(1 - high * high);
  SUN.set(-Math.sin(a) * flat, high, -Math.cos(a) * flat);
  const c = (...v: number[]): THREE.Color => new THREE.Color().setRGB(v[0], v[1], v[2], THREE.LinearSRGBColorSpace);
  const glow = at([0xffd9a0, 0xffb088, 0xb070b0], dusk);
  return {
    sky, sun: SUN, sunColor: at([0xffe8c4, 0xffd8ae, 0xe6d0b8], dusk), sunPower: num([3.0, 2.9, 1.7], dusk),
    skyLight: at([0xd8d4ff, 0xd0b4f0, 0x88a4dc], dusk), groundLight: at([0xf6c8a0, 0xf0a890, 0xa06a98], dusk), fill: num([1.35, 1.35, 1.3], dusk),
    fog: at([0xe0a8b8, 0xc98ab0, 0x7c5498], dusk), fogNear: 110, fogFar: 1150, ink: 0x4a1e3e, place: 'canyon', night: dusk,
    look: {
      ...LOOKS.bahia, ao: 0.6, aoTint: new THREE.Color(0.24, 0.1, 0.24), bloom: num([0.34, 0.42, 0.55], dusk), threshold: 1.25, exposure: num([1.02, 1.04, 1.12], dusk), contrast: 0.22, saturation: num([1.12, 1.14, 1.1], dusk), vignette: 0.14,
      shadows: at([0xffffff, 0xffffff, 0xffffff], 0).copy(c(0.515, 0.47, 0.58)), lights: c(0.525, 0.502, 0.465),
      haze: glow.clone().multiplyScalar(num([0.09, 0.13, 0.08], dusk)), hazeDir: new THREE.Vector3(SUN.x, 0.16, SUN.z).normalize(), hazeReach: 420,
    },
  };
}
