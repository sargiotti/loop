// Nitidez de la escena. En PC es fija. En celular arranca alta y baja sola si el teléfono no llega a dibujar a tiempo.
import type * as THREE from 'three';
import { getQualityChoice, quality } from '../../render/quality';

const STEPS = [2, 1.4, 1]; // píxeles por punto de pantalla. Cada escalón dibuja la mitad: con saltos chicos el teléfono sigue en 30 y parece que no ayudó
const WINDOW = 45; // cuadros que se miran antes de decidir
const WARMUP = 1000; // ms sin mirar al empezar un Hoyo o después de un cambio
const FAST = 1000 / 60;

// Píxeles de la escena por punto de pantalla, para lo que se mide en píxeles (puntitos, brillos). Sirve de uniforme.
export const px = { value: 1 };

const median = (a: number[]): number => [...a].sort((p, q) => p - q)[a.length >> 1];

// Decide el escalón a partir de los ms entre cuadros. Sin DOM, para poder probarlo.
export function createGovernor(steps: number) {
  let step = 0;
  let pace = FAST; // lo que da el teléfono sin dibujar nada: con el ahorro de batería, 30 por segundo
  let idle: number[] = [];
  let seen: number[] = [];
  let wait = WARMUP;
  let before = 0; // ms antes del último cambio
  let wasted = 0; // cambios seguidos que no ayudaron
  let settled = false;
  return {
    get step(): number {
      return step;
    },
    idle(ms: number): void {
      idle.push(ms);
      if (idle.length < WINDOW) return;
      pace = Math.min(1000 / 29, Math.max(FAST, median(idle)));
      idle = [];
    },
    rest(): void {
      seen = [];
      wait = WARMUP;
      before = 0;
    },
    // Devuelve true si cambió de escalón.
    drew(ms: number): boolean {
      if (settled) return false;
      if (wait > 0) {
        wait -= ms;
        return false;
      }
      seen.push(ms);
      if (seen.length < WINDOW) return false;
      const now = median(seen);
      seen = [];
      if (before) wasted = now > before * 0.93 ? wasted + 1 : 0;
      before = 0;
      if (wasted >= 2) {
        // Bajar no sirvió: lo que frena no es la cantidad de píxeles. Se devuelve la nitidez y no se toca más.
        step = Math.max(0, step - 2);
        settled = true;
        return true;
      }
      if (now < pace * 1.25 || step === steps - 1) return false;
      step++;
      before = now;
      wait = WARMUP / 2;
      return true;
    },
  };
}

export function createResolution(renderer: THREE.WebGLRenderer) {
  const auto = quality.level === 'low';
  const steps = getQualityChoice() === 'low' ? STEPS.slice(2) : STEPS; // "Baja" elegida a mano en Ajustes
  const governor = createGovernor(steps.length);
  const apply = (): void => {
    px.value = Math.min(window.devicePixelRatio, auto ? steps[governor.step] : quality.maxPixelRatio);
    renderer.setPixelRatio(px.value);
  };
  apply();
  return {
    idle: governor.idle,
    rest: governor.rest,
    drew(ms: number): void {
      if (auto && governor.drew(ms)) apply();
    },
  };
}
