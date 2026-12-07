import type { i18n as I18n } from 'i18next';
import appI18n from '@app/i18n';
import type { Locale } from '@app/shared/constants';

/**
 * Helpers of the app translate and format with its global i18n instance, not the one of
 * the React tree: prices ("4,00" or "4.00"), dates, error texts, category names. The build
 * renders both languages one page after the other, so that instance follows the page being
 * rendered. In the browser it is the stand-in (browserAppI18n.ts), in the page's language.
 */
export function followPageLanguage(locale: Locale) {
  if (appI18n.language !== locale) void appI18n.changeLanguage(locale);
}

/**
 * The texts an island loaded, also for the app's helpers: in the browser the global
 * instance starts empty. On the server it has all texts already, and nothing changes.
 */
export function shareTexts(texts: I18n, locale: Locale, namespaces: readonly string[]) {
  for (const namespace of namespaces) {
    if (appI18n.hasResourceBundle(locale, namespace)) continue;
    appI18n.addResourceBundle(locale, namespace, texts.getResourceBundle(locale, namespace));
  }
}
