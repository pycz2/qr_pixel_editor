import en from './en.js';

export const LANGUAGES = {
  en: 'English', zh: '简体中文', hi: 'हिन्दी', es: 'Español', ar: 'العربية', fr: 'Français',
  bn: 'বাংলা', pt: 'Português', id: 'Bahasa Indonesia', ur: 'اردو', ru: 'Русский',
};
const RTL = new Set(['ar', 'ur']);
let own = en;

export function detectLanguage() {
  for (const tag of navigator.languages ?? [navigator.language]) {
    const code = tag.toLowerCase().split('-')[0];
    if (code in LANGUAGES) return code;
  }
  return 'en';
}

export async function setLanguage(code) {
  own = code === 'en' ? en : (await import(`./${code}.js`)).default;
  document.documentElement.lang = code;
  document.documentElement.dir = RTL.has(code) ? 'rtl' : 'ltr';
  document.title = t('title');
}

const find = (dict, key) => key.split('.').reduce((o, k) => o?.[k], dict);
export function t(key, args) {
  const text = find(own, key) ?? find(en, key) ?? key;
  return args ? text.replace(/\{(\w+)\}/g, (_, k) => args[k] ?? '') : text;
}
