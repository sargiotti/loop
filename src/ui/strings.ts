const strings = {
  en: {
    title: 'Loop',
    fps: 'fps',
    kmh: 'km/h',
    tuning: 'Handling',
    camera: 'Camera',
    drift: 'Drift',
    copyConfig: 'Copy config',
    reset: 'Reset',
    lap: 'Lap',
  },
  es: {
    title: 'Loop',
    fps: 'fps',
    kmh: 'km/h',
    tuning: 'Manejo',
    camera: 'Cámara',
    drift: 'Derrape',
    copyConfig: 'Copiar config',
    reset: 'Reset',
    lap: 'Vuelta',
  },
};

export type Lang = keyof typeof strings;
export type StringKey = keyof (typeof strings)['en'];

const currentLang: Lang = 'en';

export function t(key: StringKey): string {
  return strings[currentLang][key];
}
