import type { i18n as I18n } from 'i18next';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MarketingProvider } from '@app/components/marketing/marketingEnv';
import type { Locale } from '@app/shared/constants';
import { followPageLanguage } from '../lib/appLanguage';
import { siteEnv } from '../lib/env';
import { siteI18n } from '../lib/i18n';
import { islandI18n } from '../lib/islandI18n';
import { ISLANDS, NOW } from './islandCases';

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

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterAll(() => vi.useRealTimers());

/**
 * An island loads only the namespaces it names. With them alone it must render exactly as
 * with all texts of the app, else it would show keys, or differ from the HTML it hydrates.
 * (For the app's helpers in the browser: islands.browser.test.tsx.)
 */
describe.each(['de', 'en'] as const)('islands in %s', (locale) => {
  it.each(ISLANDS)('%s has every text it needs', async (_, Component, namespaces) => {
    const own = await islandI18n(locale, namespaces);
    expect(render(Component, own, locale)).toBe(render(Component, siteI18n(locale), locale));
  });
});
