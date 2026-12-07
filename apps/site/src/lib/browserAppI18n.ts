import i18next from 'i18next';
import { DEFAULT_LOCALE, LOCALES, type Locale } from '@app/shared/constants';

/**
 * Stands in for the app's src/i18n/index.ts in the site's browser build (astro.config.mjs):
 * an instance without texts in the page's language, for app helpers that import it.
 */
const language = document.documentElement.lang || DEFAULT_LOCALE;
const i18n = i18next.createInstance();
void i18n.init({
  // One text, because i18next sets `resolvedLanguage` (which i18n/format.ts reads for numbers
  // and dates) only for a language with texts
  resources: { [language]: { site: { language } } },
  ns: ['site'],
  defaultNS: 'site',
  lng: language,
  supportedLngs: [...LOCALES],
  fallbackLng: DEFAULT_LOCALE,
  initAsync: false,
});

export function currentLocale(): Locale {
  const language = i18n.language;
  return (LOCALES as readonly string[]).includes(language) ? (language as Locale) : DEFAULT_LOCALE;
}

export default i18n;
