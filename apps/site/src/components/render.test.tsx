import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { EventTypeId } from '@app/lib/eventTypes';
import { ContactContent } from '@app/pages/public/contact/ContactContent';
import { MARKETING_PAGES, type MarketingPage } from '../marketing/marketingHeads';
import type { Locale } from '@app/shared/constants';
import { BAZAAR_TYPE_PAGES, isLocalizedRoute, localizedPath } from '@app/shared/localizedRoutes';
import { APP_URL } from '../lib/config';
import { About, BazaarType, Comparison, Features, Landing, Pricing, Switch } from './pages';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import { SiteRoot } from './SiteRoot';

/** Renders like the build does: on the server, to plain HTML. */
function render(element: ReactElement): { html: string; hrefs: string[] } {
  const html = renderToStaticMarkup(element);
  const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((match) =>
    match[1].replace(/&amp;/g, '&')
  );
  return { html, hrefs };
}

/** Where Astro puts an island, the test puts a marker */
const island = (name: string) => <div data-island={name} />;

const TYPE_OF_PAGE = Object.fromEntries(
  Object.entries(BAZAAR_TYPE_PAGES).map(([type, path]) => [path, type as EventTypeId])
);

function pageElement(page: MarketingPage, locale: Locale): ReactElement {
  switch (page) {
    case '/':
      return (
        <Landing
          locale={locale}
          process={island('process')}
          events={island('events')}
          features={island('features')}
        />
      );
    case '/features':
      return (
        <Features
          locale={locale}
          features={island('features')}
          game={island('game')}
          payment={island('payment')}
        />
      );
    case '/pricing':
      return <Pricing locale={locale} />;
    case '/about':
      return <About locale={locale} />;
    case '/contact':
      // The form is the page's one island (Contact.tsx); its HTML from the build, as here
      return (
        <div data-island="contact">
          <SiteRoot locale={locale}>
            <ContactContent send={async () => {}} />
          </SiteRoot>
        </div>
      );
    case '/vergleich':
      return <Comparison locale={locale} />;
    case '/umstieg':
      return <Switch locale={locale} />;
    default:
      return <BazaarType locale={locale} type={TYPE_OF_PAGE[page]} />;
  }
}

const ISLANDS: Partial<Record<MarketingPage, string[]>> = {
  '/': ['process', 'features', 'events'],
  '/contact': ['contact'],
  '/features': ['features', 'game', 'payment'],
};

const other = (locale: Locale): Locale => (locale === 'de' ? 'en' : 'de');

describe.each(['de', 'en'] as const)('site in %s', (locale) => {
  const versions = [{ locale: other(locale), href: localizedPath('/features', other(locale)) }];

  /** Pages of the site in its language, pages of the app, or other sites */
  function expectSiteLinks(hrefs: string[]) {
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      if (/^(https?:|mailto:|tel:)/.test(href)) continue;
      if (href.startsWith('#')) continue;
      // A section of a page, e.g. /features#card-payment: the page counts
      const path = href.replace(/#.*$/, '');
      expect(isLocalizedRoute(localizedPath(path, 'de')), href).toBe(true);
      // The other language only where the visitor switches to it
      if (!versions.some((version) => version.href === path)) {
        expect(localizedPath(path, locale), href).toBe(path);
      }
    }
  }

  it.each([
    ['header', <SiteHeader locale={locale} versions={versions} />],
    ['footer', <SiteFooter locale={locale} versions={versions} />],
  ] as const)('%s links to pages of the site in its language or into the app', (_, part) => {
    expectSiteLinks(render(part).hrefs);
  });

  it.each(MARKETING_PAGES)('%s renders in its language, with its islands', (page) => {
    const { html, hrefs } = render(pageElement(page, locale));
    expectSiteLinks(hrefs);
    // A missing text would show its key
    expect(html).not.toMatch(
      />\s*(featuresPage|landing|footer|bazaarPages|comparison|pricing|about|labelsPage|contact)\.[a-z]+\.?[a-z]*\s*</i
    );
    // Interactive parts only as islands, where the page has some
    const islands = [...html.matchAll(/data-island="([^"]+)"/g)].map((match) => match[1]);
    expect(islands).toEqual(ISLANDS[page] ?? []);
  });

  it('shows the texts and numbers of its language', () => {
    const { html } = render(pageElement('/features', locale));
    expect(html).toContain(locale === 'de' ? 'Was kann' : 'What can');
    // Prices on the example labels as in that language ("4,00" or "4.00")
    expect(html).toContain(locale === 'de' ? '4,00' : '4.00');
  });

  it('offers one session-aware app entry and localized navigation', () => {
    const { hrefs } = render(<SiteHeader locale={locale} versions={versions} />);
    expect(hrefs).toContain(`${APP_URL}/start/app`);
    expect(hrefs).not.toContain(`${APP_URL}/login`);
    expect(hrefs).not.toContain(`${APP_URL}/start/seller`);
    expect(hrefs).toContain(localizedPath('/pricing', locale));
    expect(hrefs).not.toContain(`${APP_URL}/register`);
  });

  it('leads the start buttons, app entry and legal texts into the app', () => {
    const { hrefs } = render(
      <>
        <SiteHeader locale={locale} versions={versions} />
        {pageElement('/features', locale)}
        <SiteFooter locale={locale} versions={versions} />
      </>
    );
    for (const path of ['/start/organizer', '/start/app', '/privacy', '/imprint']) {
      expect(hrefs).toContain(`${APP_URL}${path}`);
    }
  });
});
