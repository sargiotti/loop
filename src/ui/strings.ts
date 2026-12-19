const strings = {
  en: {
    title: 'Loop',
    fps: 'fps',
    kmh: 'km/h',
    tuning: 'Handling',
    camera: 'Camera',
    drift: 'Drift',
    feel: 'Feel',
    ink: 'Ink',
    copyConfig: 'Copy config',
    reset: 'Reset',
    lap: 'Lap',
    total: 'Total',
    bestLap: 'Best lap',
    position: 'Position',
    go: 'GO!',
    results: 'Results',
    finalPosition: 'Final position',
    totalTime: 'Total time',
    again: 'Race again',
    dnf: 'DNF',
  },
  es: {
    title: 'Loop',
    fps: 'fps',
    kmh: 'km/h',
    tuning: 'Manejo',
    camera: 'Cámara',
    drift: 'Derrape',
    feel: 'Sensación',
    ink: 'Tinta',
    copyConfig: 'Copiar config',
    reset: 'Reset',
    lap: 'Vuelta',
    total: 'Total',
    bestLap: 'Mejor vuelta',
    position: 'Posición',
    go: 'GO!',
    results: 'Resultados',
    finalPosition: 'Posición final',
    totalTime: 'Tiempo total',
    again: 'Volver a correr',
    dnf: 'DNF',
  },
};

export type Lang = keyof typeof strings;
export type StringKey = keyof (typeof strings)['en'];

const currentLang: Lang = 'en';

export function t(key: StringKey): string {
  return strings[currentLang][key];
}
