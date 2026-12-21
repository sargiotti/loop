// Calidad gráfica: automática (baja en celular: puntero táctil o pantalla chica) o la elegida en Ajustes;
// `?quality=low|high` la fuerza. Se decide al abrir la página: cambiarla pide recargar.
import { readPref, writePref } from '../prefs';

export type QualityLevel = 'low' | 'high';
export type QualityChoice = 'auto' | QualityLevel;

const KEY = 'loop.quality';
export const qualityForced = (): boolean => ['low', 'high'].includes(new URLSearchParams(location.search).get('quality') ?? '');
export function getQualityChoice(): QualityChoice {
  const v = readPref(KEY);
  return v === 'low' || v === 'high' ? v : 'auto';
}
export const setQualityChoice = (v: QualityChoice): void => writePref(KEY, v);

export function detectQuality(): QualityLevel {
  const forced = new URLSearchParams(location.search).get('quality');
  if (forced === 'low' || forced === 'high') return forced;
  const chosen = getQualityChoice();
  if (chosen !== 'auto') return chosen;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const small = Math.min(window.screen.width, window.screen.height) <= 600;
  return coarse || small ? 'low' : 'high';
}

const level = detectQuality();
const low = level === 'low';

export const quality = {
  level,
  maxPixelRatio: low ? 1.5 : 2,
  sceneryScale: low ? 0.6 : 1, // multiplica las distancias de dibujo de la ambientación
  inkScale: low ? 0.5 : 1, // resolución del pase de tinta
  particleScale: low ? 0.5 : 1, // multiplica la cantidad de partículas
  markLifeScale: low ? 0.4 : 1, // multiplica la duración de las marcas de Derrape (20 s -> 8 s)
  ownShadowsOnly: low, // solo el kart propio proyecta sombra
};
