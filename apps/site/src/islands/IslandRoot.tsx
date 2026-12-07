import { use, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { MarketingProvider } from '@app/components/marketing/marketingEnv';
import type { Locale } from '@app/shared/constants';
import { followPageLanguage, shareTexts } from '../lib/appLanguage';
import { siteEnv } from '../lib/env';
import { islandI18n, type Namespace } from '../lib/islandI18n';

interface IslandRootProps {
  locale: Locale;
  /** The namespaces the island's components translate with */
  namespaces: readonly Namespace[];
  children: ReactNode;
}

/**
 * SiteRoot for a component that runs in the browser (an Astro island): the same context,
 * but only the island's translations, loaded before it renders or hydrates.
 */
export function IslandRoot({ locale, namespaces, children }: IslandRootProps) {
  followPageLanguage(locale);
  const i18n = use(islandI18n(locale, namespaces));
  shareTexts(i18n, locale, namespaces);
  return (
    <I18nextProvider i18n={i18n}>
      <MarketingProvider value={siteEnv(locale)}>{children}</MarketingProvider>
    </I18nextProvider>
  );
}
