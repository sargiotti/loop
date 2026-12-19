const strings = {
  en: {
    title: 'Loop',
    fps: 'fps',
    kartLookToon: 'Look A: toon (L to switch)',
    kartLookPbr: 'Look B: PBR (L to switch)',
  },
  es: {
    title: 'Loop',
    fps: 'fps',
    kartLookToon: 'Look A: toon (L para cambiar)',
    kartLookPbr: 'Look B: PBR (L para cambiar)',
  },
};

export type Lang = keyof typeof strings;
export type StringKey = keyof (typeof strings)['en'];

const currentLang: Lang = 'en';

export function t(key: StringKey): string {
  return strings[currentLang][key];
}
