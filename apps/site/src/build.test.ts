import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MARKETING_PAGES, type MarketingPage } from '@app/pages/public/marketingHeads';
import { LOCALES } from '@app/shared/constants';
import { localizedAlternates, localizedPath } from '@app/shared/localizedRoutes';
import { SITE_URL } from './lib/config';

/**
 * The built site (`npm run build -w apps/site`), checked in CI after the build with
 * SITE_BUILD_CHECK=1: every page in every language under its address, with the right head
 * and only the islands it needs.
 */
const dist = fileURLToPath(new URL('../dist', import.meta.url));
const enabled = process.env.SITE_BUILD_CHECK === '1';

/** `/features` → features.html, `/en` → en.html, `/` → index.html (build.format 'file') */
const fileOf = (path: string) => `${dist}/${path === '/' ? 'index' : path.slice(1)}.html`;

const ISLANDS: Partial<Record<MarketingPage, string[]>> = {
  '/': ['MarketDemo', 'LandingFeatures', 'PaymentDemo', 'LandingEvents'],
  '/contact': ['Contact'],
  '/features': ['LandingFeatures', 'SortingGame', 'PaymentDemo'],
};

describe.runIf(enabled)('built site', () => {
  const pages = MARKETING_PAGES.flatMap((page) =>
    LOCALES.map((locale) => [page, locale, localizedPath(page, locale)] as const)
  );

  it.each(LOCALES)('redirects the old labels page to features in %s', (locale) => {
    const html = readFileSync(fileOf(localizedPath('/labels', locale)), 'utf8');
    const target = localizedPath('/features', locale);
    expect(html).toContain(`<link rel="canonical" href="${SITE_URL}${target}"`);
    expect(html).toContain(`content="0;url=${target}#universal-labels"`);
    expect(html).not.toContain('<astro-island');
  });

  it.each(pages)('%s in %s is %s', (page, locale, path) => {
    expect(existsSync(fileOf(path)), fileOf(path)).toBe(true);
    const html = readFileSync(fileOf(path), 'utf8');
    expect(html).toContain(`<html lang="${locale}"`);
    expect(html).toContain(`<link rel="canonical" href="${SITE_URL}${path}"`);
    for (const alternate of localizedAlternates(page)) {
      expect(html).toContain(`hreflang="${alternate.locale}" href="${SITE_URL}${alternate.path}"`);
    }
    expect(html).toContain(`hreflang="x-default" href="${SITE_URL}${localizedPath(page, 'de')}"`);
    const islands = [
      ...html.matchAll(/<astro-island[^>]*component-export="default"[^>]*opts="([^"]*)"/g),
    ].map((match) => JSON.parse(match[1].replace(/&quot;/g, '"')).name as string);
    expect(islands).toEqual(ISLANDS[page] ?? []);
  });

  it('lists every page in the sitemap, and the sitemaps in robots.txt', () => {
    const sitemap = readFileSync(`${dist}/sitemap.xml`, 'utf8');
    for (const [, , path] of pages) expect(sitemap).toContain(`<loc>${SITE_URL}${path}</loc>`);
    expect(sitemap.match(/<loc>/g)).toHaveLength(pages.length);
    expect(readFileSync(`${dist}/robots.txt`, 'utf8')).toContain(
      `Sitemap: ${SITE_URL}/sitemap.xml`
    );
  });
});
