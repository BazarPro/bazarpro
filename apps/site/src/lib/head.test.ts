import { describe, expect, it } from 'vitest';
import { LOCALIZED_ROUTES } from '@app/shared/localizedRoutes';
import { siteEnv } from './env';
import { localeStaticPaths, pageHead } from './head';

const SITE = 'https://site.test';

describe('pageHead', () => {
  it('names the German address as canonical and default for German', () => {
    const head = pageHead('/features', 'de', SITE);
    expect(head.canonical).toBe(`${SITE}/features`);
    expect(head.ogLocale).toBe('de_DE');
    expect(head.ogLocaleAlternates).toEqual(['en_US']);
    expect(head.alternates).toEqual([
      { hreflang: 'de', href: `${SITE}/features` },
      { hreflang: 'x-default', href: `${SITE}/features` },
      { hreflang: 'en', href: `${SITE}/en/features` },
    ]);
  });

  it('names the prefixed address as canonical for English, the start page as /en', () => {
    expect(pageHead('/features', 'en', SITE).canonical).toBe(`${SITE}/en/features`);
    expect(pageHead('/', 'en', SITE).canonical).toBe(`${SITE}/en`);
    expect(pageHead('/', 'de', SITE).canonical).toBe(`${SITE}/`);
  });

  it('lists every language version of every page of the site', () => {
    for (const route of LOCALIZED_ROUTES) {
      expect(pageHead(route, 'de', SITE).alternates).toHaveLength(3);
    }
  });
});

describe('localeStaticPaths', () => {
  it('builds German without prefix and English under /en', () => {
    expect(localeStaticPaths()).toEqual([
      { params: { lang: undefined }, props: { locale: 'de' } },
      { params: { lang: 'en' }, props: { locale: 'en' } },
    ]);
  });
});

describe('siteEnv', () => {
  it('links into the app on its domain and to pages of the site in the language', () => {
    const env = siteEnv('en', 'https://app.test');
    expect(env.app('/login')).toBe('https://app.test/login');
    expect(env.page('/pricing')).toBe('/en/pricing');
    expect(env.page('/')).toBe('/en');
    // Pages of the app keep their address (no /en prefix)
    expect(env.page('/privacy')).toBe('/privacy');
    expect(env.isAuthenticated).toBe(false);
  });
});
