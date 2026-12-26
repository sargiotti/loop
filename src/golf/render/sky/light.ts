// La luz de Jardines del Cielo (G-25). La vuelta dura un día: `hour` 0 = amanece rosado, 0,5 = pleno día celeste, 1 = tarde dorada.
import * as THREE from 'three';
import { LOOKS } from '../../../render/light-pass';
import type { Stage } from '../stage';
import { SUN } from '../beach/kit';

const step = (n: number, k: number): [number, number] => {
  const u = Math.max(0, Math.min(1, k)) * (n - 1);
  const i = Math.min(n - 2, Math.floor(u));
  return [i, u - i];
};
const at = (list: readonly number[], k: number): THREE.Color => {
  const [i, u] = step(list.length, k);
  return new THREE.Color(list[i]).lerp(new THREE.Color(list[i + 1]), u);
};
const num = (list: readonly number[], k: number): number => {
  const [i, u] = step(list.length, k);
  return list[i] + (list[i + 1] - list[i]) * u;
};
const DAY = {
  zenith: [0x4680dc, 0x1a72de, 0x1b70dc, 0x3c70d6], high: [0x8cb6f4, 0x54aef6, 0x58b0f4, 0x8aaef2], low: [0xffcccc, 0xaee2fc, 0xb8e4fa, 0xffd2ac], horizon: [0xffe8c8, 0xecf9ff, 0xf6f8f0, 0xffeab8], sun: [0xfff0c8, 0xfffbe8, 0xfffae0, 0xffeeb4],
  cloudLit: [0xfff4ea, 0xffffff, 0xffffff, 0xfff2dc], cloudMid: [0xfad4d8, 0xd8eafc, 0xdcebfb, 0xfad2c2], cloudDark: [0xb8aae2, 0x9cc4f2, 0xa4c4f0, 0xbea4d8],
  seaLit: [0xfff0f0, 0xf6fbff, 0xf8fbff, 0xfff0e0], seaDark: [0xa99ce4, 0x7eaef2, 0x88b2f0, 0xb898d8],
} as const;
export const day = (name: keyof typeof DAY, hour: number): THREE.Color => at(DAY[name], hour);
export const sunLift = (hour: number): number => num([0.2, 0.62, 0.62, 0.24], hour); // radianes sobre el horizonte, el disco que se ve

export function skyStage(hour: number, sunTurn: number, sky: THREE.Mesh): Stage {
  // `sunTurn`: de qué lado está el sol, en grados desde la dirección del tiro hacia la izquierda.
  const [a, high] = [(sunTurn * Math.PI) / 180, num([0.62, 0.78, 0.76, 0.6], hour)];
  const flat = Math.sqrt(1 - high * high);
  SUN.set(-Math.sin(a) * flat, high, -Math.cos(a) * flat);
  const c = (...v: number[]): THREE.Color => new THREE.Color().setRGB(v[0], v[1], v[2], THREE.LinearSRGBColorSpace);
  return {
    sky, sun: SUN, sunColor: at([0xffe6cc, 0xfff6e2, 0xfff4dc, 0xffe2b4], hour), sunPower: num([2.9, 3.05, 3.05, 3.0], hour),
    skyLight: at([0xd6ccfa, 0xc4defc, 0xc8defa, 0xd8ccf4], hour), groundLight: at([0xf6d4d0, 0xe6eefa, 0xeeeef2, 0xf8d6b8], hour), fill: num([1.35, 1.4, 1.4, 1.35], hour), // las nubes devuelven luz desde abajo
    fog: at([0xf0c4d4, 0xbfe0fa, 0xc8e2f8, 0xf6d0bc], hour), fogNear: 170, fogFar: 1500, ink: 0x3a2a50, place: 'sky', night: 0,
    look: {
      ...LOOKS.bahia, ao: 0.55, aoTint: new THREE.Color(0.16, 0.18, 0.36), bloom: num([0.4, 0.34, 0.34, 0.42], hour), threshold: 1.2, exposure: num([1.02, 1, 1, 1.02], hour), contrast: 0.2, saturation: 1.16, vignette: 0.12,
      shadows: c(0.49, 0.49, 0.58), lights: c(0.515, 0.504, 0.48),
      haze: at([0xffb8b0, 0xbfe4ff, 0xd8ecff, 0xffc88c], hour).multiplyScalar(num([0.11, 0.05, 0.05, 0.13], hour)), hazeDir: new THREE.Vector3(SUN.x, 0.16, SUN.z).normalize(), hazeReach: 480,
    },
  };
}
