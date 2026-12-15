import { DEFAULT_LOCALE, LOCALES, type Locale } from '@app/shared/constants';
import { localizedAlternates, localizedPath } from '@app/shared/localizedRoutes';

/** Open Graph names of the languages, as in the app (components/seo/Seo.tsx) */
const OG_LOCALES: Record<Locale, string> = { de: 'de_DE', en: 'en_US' };

export interface PageHead {
  /** Absolute address of the page in its language */
  canonical: string;
  /** hreflang links to every language version, German also as x-default */
  alternates: { hreflang: string; href: string }[];
  ogLocale: string;
  ogLocaleAlternates: string[];
}

/**
 * The language-dependent part of a page's head: the same addresses the app names for its
 * pages (src/shared/localizedRoutes.ts), now under the site's domain.
 */
export function pageHead(path: string, locale: Locale, siteUrl: string): PageHead {
  const versions = localizedAlternates(path);
  return {
    canonical: `${siteUrl}${localizedPath(path, locale)}`,
    alternates: versions.flatMap((version) => {
      const href = `${siteUrl}${version.path}`;
      const entry = { hreflang: version.locale, href };
      return version.locale === DEFAULT_LOCALE ? [entry, { hreflang: 'x-default', href }] : [entry];
    }),
    ogLocale: OG_LOCALES[locale],
    ogLocaleAlternates: LOCALES.filter((other) => other !== locale).map(
      (other) => OG_LOCALES[other]
    ),
  };
}

/**
 * Static paths of a page in every language: `/features` (German, no prefix) and
 * `/en/features`, through the rest parameter `[...lang]`.
 */
export function localeStaticPaths() {
  return LOCALES.map((locale) => ({
    params: { lang: locale === DEFAULT_LOCALE ? undefined : locale },
    props: { locale },
  }));
}
