import type { i18n as I18n } from 'i18next';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import { MarketingProvider } from '@app/components/marketing/marketingEnv';
import { SortingGame } from '@app/pages/public/company/components/SortingGame';
import { LandingFeatures } from '@app/pages/public/landing/components/LandingFeatures';
import { LandingProcess } from '@app/pages/public/landing/components/LandingProcess';
import type { Locale } from '@app/shared/constants';
import { followPageLanguage } from '../lib/appLanguage';
import { siteEnv } from '../lib/env';
import { siteI18n } from '../lib/i18n';
import { islandI18n, type Namespace } from '../lib/islandI18n';
import { NAMESPACES as FEATURES } from './LandingFeatures';
import { NAMESPACES as PROCESS } from './LandingProcess';
import { NAMESPACES as GAME } from './SortingGame';

function render(Component: ComponentType, i18n: I18n, locale: Locale) {
  followPageLanguage(locale);
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <MarketingProvider value={siteEnv(locale)}>
        <Component />
      </MarketingProvider>
    </I18nextProvider>
  );
}

const ISLANDS: [string, ComponentType, readonly Namespace[]][] = [
  ['LandingProcess', LandingProcess, PROCESS],
  ['LandingFeatures', () => <LandingFeatures compact />, FEATURES],
  ['LandingFeatures (full)', LandingFeatures, FEATURES],
  ['SortingGame', SortingGame, GAME],
];

/**
 * An island loads only the namespaces it names. With them alone it must render exactly as
 * with all texts of the app, else it would show keys, or differ from the HTML it hydrates.
 */
describe.each(['de', 'en'] as const)('islands in %s', (locale) => {
  it.each(ISLANDS)('%s has every text it needs', async (_, Component, namespaces) => {
    const own = await islandI18n(locale, namespaces);
    expect(render(Component, own, locale)).toBe(render(Component, siteI18n(locale), locale));
  });
});
