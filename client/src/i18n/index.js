import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.js';

const LANGUAGE_STORAGE_KEY = 'servecircle_language';

const savedLanguage =
  typeof window !== 'undefined' ? localStorage.getItem(LANGUAGE_STORAGE_KEY) || 'en' : 'en';

const i18nInstance = i18n.createInstance();

i18nInstance.use({
  type: 'postProcessor',
  name: 'localizeNumbers',
  process: function (value, key, options, translator) {
    if (typeof value !== 'string') return value;
    const lang = translator.language;
    if (lang === 'hi') {
      return value.replace(/\d/g, (d) => '०१२३४५६७८९'[d]);
    } else if (lang === 'gu') {
      return value.replace(/\d/g, (d) => '૦૧૨૩૪૫૬૭૮૯'[d]);
    }
    return value;
  },
});

const localeLoaders = {
  hi: () => import('./hi.js'),
  gu: () => import('./gu.js'),
};

export async function ensureLocaleLoaded(lng) {
  const code = String(lng || '').split('-')[0].toLowerCase();
  const loader = localeLoaders[code];
  if (!loader) return;
  if (i18nInstance.hasResourceBundle(code, 'translation')) return;
  const mod = await loader();
  i18nInstance.addResourceBundle(code, 'translation', mod.default || mod, true, true);
}

i18nInstance.use(initReactI18next).init({
  resources: {
    en: { translation: en },
  },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
  react: {
    useSuspense: false,
  },
  postProcess: ['localizeNumbers'],
});

const baseChangeLanguage = i18nInstance.changeLanguage.bind(i18nInstance);
i18nInstance.changeLanguage = async (lng, callback) => {
  await ensureLocaleLoaded(lng);
  return baseChangeLanguage(lng, callback);
};

if (savedLanguage && savedLanguage !== 'en' && localeLoaders[savedLanguage]) {
  void ensureLocaleLoaded(savedLanguage).then(() => baseChangeLanguage(savedLanguage));
}

i18nInstance.on('languageChanged', (lng) => {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, lng);
    } catch (e) {
      console.warn('Failed to persist language preference:', e);
    }
  }
});

export default i18nInstance;
