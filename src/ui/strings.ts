const strings = {
  en: {
    title: 'Loop',
    fps: 'fps',
  },
  es: {
    title: 'Loop',
    fps: 'fps',
  },
};

export type Lang = keyof typeof strings;
export type StringKey = keyof (typeof strings)['en'];

const currentLang: Lang = 'en';

export function t(key: StringKey): string {
  return strings[currentLang][key];
}
