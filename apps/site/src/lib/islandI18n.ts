import i18next, { type i18n as I18n } from 'i18next';
import { DEFAULT_LOCALE, LOCALES, type Locale } from '@app/shared/constants';

/**
 * Translation files of the app and the site, each loaded only when an island needs it: a page with an
 * island loads the namespaces of that island in its language, not all texts of the app.
 */
const files = import.meta.glob<Record<string, unknown>>(
  [
    '../../../../src/locales/*/{account,common,errors,events,organizer,public,records}.json',
    '../locales/*/*.json',
  ],
  { import: 'default' }
);

/** The namespaces of the islands; a new one also goes into the pattern above. */
export type Namespace =
  | 'account'
  | 'common'
  | 'company'
  | 'errors'
  | 'events'
  | 'landing'
  | 'organizer'
  | 'public'
  | 'records';

const instances = new Map<string, Promise<I18n>>();

/**
 * An i18n instance with the given namespaces in one language, for an island. The same
 * promise for the same request: React's `use()` suspends once, on the server (the renderer
 * waits for all of it) and on hydration, then reads the instance.
 */
export function islandI18n(locale: Locale, namespaces: readonly Namespace[]): Promise<I18n> {
  const key = `${locale}:${namespaces.join(',')}`;
  let instance = instances.get(key);
  if (!instance) {
    instance = load(locale, namespaces);
    instances.set(key, instance);
  }
  return instance;
}

async function load(locale: Locale, namespaces: readonly Namespace[]): Promise<I18n> {
  const bundles = await Promise.all(
    namespaces.map(async (namespace) => {
      const file =
        files[`../locales/${locale}/${namespace}.json`] ??
        files[`../../../../src/locales/${locale}/${namespace}.json`];
      if (!file) throw new Error(`No translations for ${locale}/${namespace}`);
      return [namespace, await file()] as const;
    })
  );
  const instance = i18next.createInstance();
  await instance.init({
    resources: { [locale]: Object.fromEntries(bundles) },
    lng: locale,
    supportedLngs: [...LOCALES],
    // Every key exists in every language (src/i18n/locales.test.ts), so no fallback to load
    fallbackLng: locale === DEFAULT_LOCALE ? DEFAULT_LOCALE : false,
    ns: [...namespaces],
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    initAsync: false,
  });
  return instance;
}
