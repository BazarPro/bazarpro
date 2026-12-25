import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { DEFAULT_LOCALE, LOCALES, type Locale } from '../shared/constants';
import { isGermanContentPath, localeOfPath, splitLocalePrefix } from '../shared/localizedRoutes';

/** Where the chosen language is remembered for visitors without account */
export const LANGUAGE_STORAGE_KEY = 'bazarpro.language';
/** Set by HomePage while signed in: `/` is then the overview, not the landing page */
const SIGNED_IN_KEY = 'bazarpro.signedIn';

function isLocale(value: string | null | undefined): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}

function readStorage(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The language the visitor chose (language switcher or account), if any. */
export function storedLocale(): Locale | null {
  const value = readStorage(LANGUAGE_STORAGE_KEY);
  return isLocale(value) ? value : null;
}

/** Remembers an explicit choice of language. */
export function storeLocale(locale: Locale) {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, locale);
  } catch {
    // Private mode: the choice lasts until the page is closed
  }
}

/** The first supported language of the browser, if any. */
export function browserLocale(): Locale | null {
  if (typeof navigator === 'undefined') return null;
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const language of languages) {
    const code = language?.split('-')[0].toLowerCase();
    if (isLocale(code)) return code;
  }
  return null;
}

export function rememberedSignIn(): boolean {
  return readStorage(SIGNED_IN_KEY) === '1';
}

/**
 * The language a page dictates. Pages with an address per language (`/features`,
 * `/en/features`) follow the address, so search engines, which render with an English
 * browser, index German under the German address. `/` is the landing page only for
 * visitors; signed in it is the overview in the user's language. Event and product
 * pages show German content and default to German. Null: the visitor's language.
 */
export function pageLocale(pathname: string, signedIn: boolean): Locale | null {
  const fromPath = localeOfPath(pathname);
  if (fromPath) {
    const isStart = splitLocalePrefix(pathname).path === '/';
    // Signed in, `/` follows the user's language; `/en` stays English
    if (isStart && signedIn && fromPath === DEFAULT_LOCALE) return null;
    return fromPath;
  }
  if (isGermanContentPath(pathname)) return storedLocale() ?? DEFAULT_LOCALE;
  return null;
}

/** The language to show on a page. */
export function detectLocale(pathname: string, signedIn: boolean): Locale {
  return pageLocale(pathname, signedIn) ?? storedLocale() ?? browserLocale() ?? DEFAULT_LOCALE;
}

/**
 * The texts, each language its own chunk (vite.config.ts): a visitor downloads the one they
 * read. Without the mail texts, which only the mail preview needs (src/shared/i18n.ts).
 */
const files = import.meta.glob<Record<string, unknown>>(
  ['../locales/*/*.json', '!../locales/*/mail.json'],
  { import: 'default' }
);

// Starts without texts: `textsReady` brings those of the first language
void i18n.use(initReactI18next).init({
  resources: {},
  lng: detectLocale(
    typeof window === 'undefined' ? '/' : window.location.pathname,
    rememberedSignIn()
  ),
  supportedLngs: [...LOCALES],
  // "en-US" means English
  nonExplicitSupportedLngs: true,
  load: 'languageOnly',
  // Every key exists in every language (locales.test.ts), so there is no second one to load
  fallbackLng: false,
  defaultNS: 'common',
  interpolation: { escapeValue: false },
  initAsync: false,
});

/**
 * Texts only the pages of the team, the admins and signed-in sellers use, 60 % of all: loaded
 * with those pages.
 */
const TEAM_TEXTS = /\/(organizer|admin|onboarding|dashboard|leftovers)\.json$/;
let teamTexts = false;

/** Whether the texts are there that the open pages need. */
export function hasTexts(locale: Locale): boolean {
  return (
    i18n.hasResourceBundle(locale, 'common') &&
    (!teamTexts || i18n.hasResourceBundle(locale, 'organizer'))
  );
}

const loading = new Map<string, Promise<void>>();

function loadPart(locale: Locale, team: boolean): Promise<void> {
  if (i18n.hasResourceBundle(locale, team ? 'organizer' : 'common')) return Promise.resolve();
  const key = `${locale}:${team}`;
  let promise = loading.get(key);
  if (!promise) {
    promise = Promise.all(
      Object.entries(files)
        .filter(([path]) => path.startsWith(`../locales/${locale}/`))
        .filter(([path]) => TEAM_TEXTS.test(path) === team)
        .map(async ([path, load]) => [path, await load()] as const)
    )
      .then((texts) => {
        for (const [path, text] of texts) {
          i18n.addResourceBundle(locale, path.replace(/^.*\/|\.json$/g, ''), text);
        }
      })
      // Also after a failure, so the next call tries again
      .finally(() => loading.delete(key));
    loading.set(key, promise);
  }
  return promise;
}

/** Loads the texts of a language, without switching to it. */
export async function loadTexts(locale: Locale): Promise<void> {
  // Again when a page of the team opened meanwhile
  while (!hasTexts(locale)) {
    await Promise.all([loadPart(locale, false), teamTexts && loadPart(locale, true)]);
  }
}

/** Before a page of the team shows; from then on every language comes with these texts. */
export async function loadTeamTexts(): Promise<void> {
  teamTexts = true;
  // Again when the language changed meanwhile
  while (!hasTexts(currentLocale())) await loadTexts(currentLocale());
}

let wanted: Locale | null = null;

/**
 * Switches the language once its texts are there; without connection the current one stays.
 * Of several calls the last one counts.
 */
export async function showLocale(locale: Locale): Promise<void> {
  wanted = locale;
  if (!hasTexts(locale)) {
    try {
      await loadTexts(locale);
    } catch (error) {
      console.warn(`Texts of ${locale} unavailable`, error);
      return;
    }
    if (wanted !== locale) return;
  }
  await i18n.changeLanguage(locale);
}

/** Before the first render: the texts of the language the page starts in. */
export async function textsReady(): Promise<void> {
  const locale = currentLocale();
  await loadTexts(locale);
  // Sets `resolvedLanguage`, which i18next only does for a language with texts
  await i18n.changeLanguage(locale);
}

function applyDocumentLanguage(language: string) {
  if (typeof document !== 'undefined') document.documentElement.lang = language;
}
applyDocumentLanguage(i18n.language);
i18n.on('languageChanged', applyDocumentLanguage);

/** The current language as one of LOCALES. */
export function currentLocale(): Locale {
  const language = i18n.resolvedLanguage ?? i18n.language;
  return isLocale(language) ? language : DEFAULT_LOCALE;
}

export default i18n;
