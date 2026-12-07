import appI18n from '@app/i18n';
import type { Locale } from '@app/shared/constants';

/**
 * Helpers of the app format numbers and dates in the language of its global i18n instance
 * (lib/utils.formatPrice: "4,00" or "4.00"). The build renders both languages one page after
 * the other, so that instance follows the page being rendered. In the browser it is the
 * empty stand-in (browserAppI18n.ts), already in the page's language.
 */
export function followPageLanguage(locale: Locale) {
  if (appI18n.language !== locale) void appI18n.changeLanguage(locale);
}
