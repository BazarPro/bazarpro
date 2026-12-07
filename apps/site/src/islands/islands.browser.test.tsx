import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import appI18n from '@app/i18n';
import { MarketingProvider } from '@app/components/marketing/marketingEnv';
import { ApiError } from '@app/lib/api/apiError';
import { getUserFacingErrorMessage } from '@app/lib/errors';
import { LOCALES, type Locale } from '@app/shared/constants';
import { followPageLanguage, shareTexts } from '../lib/appLanguage';
import { siteEnv } from '../lib/env';
import { siteI18n } from '../lib/i18n';
import { islandI18n, type Namespace } from '../lib/islandI18n';
import { NAMESPACES as CONTACT } from './Contact';
import { ISLANDS, NOW } from './islandCases';

/**
 * In the browser the app's global i18n (src/i18n) is the empty stand-in of the site
 * (browserAppI18n.ts), with only the texts the islands on the page loaded. The app's
 * helpers (dates, prices, registration, error texts) translate with it, so an island's
 * namespaces must be enough for them as well.
 */
vi.mock('@app/i18n', () => import('../lib/browserAppI18n'));

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterAll(() => vi.useRealTimers());

/** As on a new page: the stand-in without texts of islands */
beforeEach(() => {
  for (const locale of LOCALES) {
    for (const namespace of Object.keys(appI18n.store.data[locale] ?? {})) {
      if (namespace !== 'site') appI18n.removeResourceBundle(locale, namespace);
    }
  }
});

/** Renders an island as in the browser, the stand-in with the given texts */
async function render(
  Component: ComponentType,
  locale: Locale,
  namespaces: readonly Namespace[],
  shared: readonly string[]
) {
  const own = await islandI18n(locale, namespaces);
  followPageLanguage(locale);
  shareTexts(shared.length === namespaces.length ? own : siteI18n(locale), locale, shared);
  return renderToStaticMarkup(
    <I18nextProvider i18n={own}>
      <MarketingProvider value={siteEnv(locale)}>
        <Component />
      </MarketingProvider>
    </I18nextProvider>
  );
}

describe.each(['de', 'en'] as const)('islands in the browser in %s', (locale) => {
  it('start without texts', () => {
    expect(appI18n.hasResourceBundle(locale, 'common')).toBe(false);
  });

  it.each(ISLANDS)('%s needs no other texts', async (_, Component, namespaces) => {
    const own = await render(Component, locale, namespaces, namespaces);
    const all = Object.keys(siteI18n(locale).store.data[locale]);
    expect(own).toBe(await render(Component, locale, namespaces, all));
  });

  it('names a refusal of the contact form in the page language', async () => {
    followPageLanguage(locale);
    shareTexts(await islandI18n(locale, CONTACT), locale, CONTACT);
    const refusal = new ApiError(400, { code: 'contact.invalidEmail', message: 'invalid' });
    expect(getUserFacingErrorMessage(refusal)).toBe(
      locale === 'de'
        ? 'Bitte gib eine gültige E-Mail-Adresse an, damit wir dir antworten können.'
        : 'Please enter a valid email address so we can reply to you.'
    );
  });
});
