// La luz de Cumbre Nevada (G-23). La vuelta dura una noche: `hour` 0 = recién anochece, 0,5 = noche con la aurora a pleno, 1 = amanece en la cumbre.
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
export const NIGHT = {
  zenith: [0x24307e, 0x141a56, 0x4668c4], high: [0x5a5fc0, 0x343c96, 0x97a4e8], low: [0xb08ad8, 0x7a68c4, 0xffb4b4], horizon: [0xf6b0cc, 0xb497de, 0xffdca4], sun: [0xe8ecff, 0xe8f0ff, 0xfff0c0],
  peak: [0x8c9ee8, 0x7486d8, 0xa6a6e4], peakDark: [0x6a7acc, 0x5464bc, 0x8486cc], snow: [0xf8f8ff, 0xf0f6ff, 0xfff2ea], snowDark: [0x9fa8e6, 0x7f90d8, 0xb8a8e4],
  cloud: [0xf0e4fa, 0xd0d6fa, 0xfff0e4], cloudDark: [0xa79cde, 0x8088d4, 0xd8a8cc],
} as const;
export const night = (name: keyof typeof NIGHT, hour: number): THREE.Color => at(NIGHT[name], hour);
export const auroraPower = (hour: number): number => num([0.5, 1, 0.12], hour);
export const lampPower = (hour: number): number => num([1.05, 1.25, 0.7], hour);

export function snowStage(hour: number, sunTurn: number, sky: THREE.Mesh): Stage {
  // `sunTurn`: de qué lado está la luna (al final, el sol), en grados desde la dirección del tiro hacia la izquierda.
  const [a, high] = [(sunTurn * Math.PI) / 180, num([0.62, 0.66, 0.5], hour)];
  const flat = Math.sqrt(1 - high * high);
  SUN.set(-Math.sin(a) * flat, high, -Math.cos(a) * flat);
  const c = (...v: number[]): THREE.Color => new THREE.Color().setRGB(v[0], v[1], v[2], THREE.LinearSRGBColorSpace);
  return {
    sky, sun: SUN, sunColor: at([0xfaf4ff, 0xe8f2ff, 0xffe6c4], hour), sunPower: num([2.7, 2.5, 2.9], hour),
    skyLight: at([0xb4bcf6, 0xa6bcf8, 0xccd0fa], hour), groundLight: at([0xc0a4dc, 0x9a9cdc, 0xf0c0c4], hour), fill: num([1.3, 1.2, 1.35], hour),
    fog: at([0xb79ad6, 0x8482cc, 0xf0bcc4], hour), fogNear: 120, fogFar: 1100, ink: 0x263066, place: 'snow', night: 1 - Math.max(0, hour - 0.75) * 4,
    look: {
      ...LOOKS.bahia, ao: 0.6, aoTint: new THREE.Color(0.14, 0.18, 0.4), bloom: num([0.42, 0.5, 0.36], hour), threshold: 1.12, exposure: num([1, 1.02, 1.02], hour), contrast: 0.2, saturation: 1.14, vignette: 0.15,
      shadows: c(0.475, 0.49, 0.58), lights: c(0.505, 0.502, 0.5),
      haze: at([0xc0a0e0, 0x80a0e8, 0xffc890], hour).multiplyScalar(num([0.05, 0.04, 0.12], hour)), hazeDir: new THREE.Vector3(SUN.x, 0.16, SUN.z).normalize(), hazeReach: 420,
    },
  };
}
