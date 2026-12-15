import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { MarketingProvider } from '@app/components/marketing/marketingEnv';
import type { Locale } from '@app/shared/constants';
import { followPageLanguage } from '../lib/appLanguage';
import { siteEnv } from '../lib/env';
import { siteI18n } from '../lib/i18n';

/**
 * Everything the app's marketing components need around them on the site: the texts in the
 * page's language and the links into the app. Astro renders each React component on its
 * own, so every component a page renders sits in a SiteRoot of its own.
 */
export function SiteRoot({ locale, children }: { locale: Locale; children: ReactNode }) {
  followPageLanguage(locale);
  return (
    <I18nextProvider i18n={siteI18n(locale)}>
      <MarketingProvider value={siteEnv(locale)}>{children}</MarketingProvider>
    </I18nextProvider>
  );
}
