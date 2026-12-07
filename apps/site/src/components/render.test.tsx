import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { isLocalizedRoute, localizedPath } from '@app/shared/localizedRoutes';
import type { Locale } from '@app/shared/constants';
import { APP_URL } from '../lib/config';
import { Features } from './pages/Features';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';

/** Renders like the build does: on the server, to plain HTML. */
function hrefsOf(element: ReactElement): { html: string; hrefs: string[] } {
  const html = renderToStaticMarkup(element);
  const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((match) =>
    match[1].replace(/&amp;/g, '&')
  );
  return { html, hrefs };
}

const other = (locale: Locale): Locale => (locale === 'de' ? 'en' : 'de');

describe.each(['de', 'en'] as const)('site in %s', (locale) => {
  const versions = [{ locale: other(locale), href: localizedPath('/features', other(locale)) }];
  const parts: [string, ReactElement][] = [
    ['header', <SiteHeader locale={locale} versions={versions} wide />],
    ['features', <Features locale={locale} />],
    ['footer', <SiteFooter locale={locale} versions={versions} />],
  ];

  it.each(parts)('%s links to pages of the site in its language or into the app', (_, part) => {
    const { hrefs } = hrefsOf(part);
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      if (/^(https?:|mailto:)/.test(href)) continue;
      expect(isLocalizedRoute(localizedPath(href, 'de')), href).toBe(true);
      // The other language only where the visitor switches to it
      if (!versions.some((version) => version.href === href)) {
        expect(localizedPath(href, locale), href).toBe(href);
      }
    }
  });

  it('shows the texts of its language', () => {
    const { html } = hrefsOf(<Features locale={locale} />);
    expect(html).toContain(locale === 'de' ? 'Alles für deinen' : 'Everything for your');
    // A missing text would show its key
    expect(html).not.toMatch(/\b(featuresPage|landing|footer)\.[a-z]+\.[a-z]/i);
  });

  it('leads the start buttons, sign-in and legal texts into the app', () => {
    const { hrefs } = hrefsOf(
      <>
        <SiteHeader locale={locale} versions={versions} wide />
        <Features locale={locale} />
        <SiteFooter locale={locale} versions={versions} />
      </>
    );
    for (const path of ['/start/organizer', '/start/seller', '/login', '/privacy', '/imprint']) {
      expect(hrefs).toContain(`${APP_URL}${path}`);
    }
  });
});
