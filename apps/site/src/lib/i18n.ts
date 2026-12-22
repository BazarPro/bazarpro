import i18next, { type i18n as I18n } from 'i18next';
import { DEFAULT_LOCALE, LOCALES, type Locale } from '@app/shared/constants';
import appI18n from '@app/i18n';
import { resources } from './texts';

// The app's own instance loads its texts later, in the browser; the build renders right away
// with helpers that use it (appLanguage.ts)
for (const [language, namespaces] of Object.entries(resources)) {
  for (const [namespace, texts] of Object.entries(namespaces)) {
    appI18n.addResourceBundle(language, namespace, texts);
  }
}
void appI18n.changeLanguage(appI18n.language);

const instances = new Map<Locale, I18n>();

/**
 * The texts of the app and the site in one language. The build renders every language,
 * so each gets its own instance instead of switching the app's global one.
 */
export function siteI18n(locale: Locale): I18n {
  let instance = instances.get(locale);
  if (!instance) {
    instance = i18next.createInstance();
    void instance.init({
      resources,
      lng: locale,
      supportedLngs: [...LOCALES],
      fallbackLng: DEFAULT_LOCALE,
      defaultNS: 'common',
      interpolation: { escapeValue: false },
      // Resources are at hand: ready right away, no promise to wait for
      initAsync: false,
    });
    instances.set(locale, instance);
  }
  return instance;
}
