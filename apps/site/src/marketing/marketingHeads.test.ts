import { describe, expect, it } from 'vitest';
import { siteI18n } from '../lib/i18n';
import { LOCALES } from '@app/shared/constants';
import { isLocalizedRoute, MARKETING_ROUTES } from '@app/shared/localizedRoutes';
import { FEATURE_LIST, MARKETING_PAGES, marketingFaq, marketingHead } from './marketingHeads';

const FAQ_PAGES = [
  '/pricing',
  '/vergleich',
  '/umstieg',
  '/kinderbasar',
  '/kleiderbasar',
  '/skibasar',
  '/fahrradboerse',
];

/** A text that is still its key, as i18next shows a missing one */
const looksLikeKey = (text: string) => /^[a-z]+(\.[a-zA-Z]+)+$/.test(text);

describe('marketing heads', () => {
  it('cover the start page, the contact page and every marketing route', () => {
    expect([...MARKETING_PAGES].sort()).toEqual(
      [
        '/',
        '/contact',
        // Redirects to a section of /features
        ...MARKETING_ROUTES.filter((route) => route !== '/labels'),
      ].sort()
    );
    for (const page of MARKETING_PAGES) expect(isLocalizedRoute(page), page).toBe(true);
  });

  describe.each(LOCALES)('in %s', (locale) => {
    const texts = siteI18n(locale);

    it.each(MARKETING_PAGES)('%s has a title, a description and its questions', (page) => {
      const head = marketingHead(page, { i18n: texts, siteUrl: 'https://site.test' });
      expect(head.title.length).toBeGreaterThan(10);
      expect(head.description.length).toBeGreaterThan(50);
      expect(looksLikeKey(head.title) || looksLikeKey(head.description)).toBe(false);

      const faq = marketingFaq(page, texts);
      expect(faq.length > 0).toBe(FAQ_PAGES.includes(page));
      for (const entry of faq) {
        expect(looksLikeKey(entry.question) || looksLikeKey(entry.answer), entry.question).toBe(
          false
        );
      }

      const blocks = [head.jsonLd ?? []].flat();
      expect(blocks.length).toBe(page === '/contact' ? 0 : page === '/features' ? 1 : 2);
      for (const block of blocks) {
        if ('url' in block) expect(block.url).toBe('https://site.test');
        if (block['@type'] === 'SoftwareApplication') expect(block.inLanguage).toBe(locale);
        if (block['@type'] === 'FAQPage') {
          expect((block.mainEntity as unknown[]).length).toBe(faq.length);
        }
      }
    });

    it('lists every feature of /features', () => {
      const head = marketingHead('/features', { i18n: texts, siteUrl: 'https://site.test' });
      const app = head.jsonLd as { featureList: string[] };
      expect(app.featureList).toHaveLength(FEATURE_LIST.length);
      expect(app.featureList.some(looksLikeKey)).toBe(false);
    });
  });

  it('follows the language of the instance it gets', () => {
    const de = marketingHead('/pricing', { i18n: siteI18n('de'), siteUrl: '' });
    const en = marketingHead('/pricing', { i18n: siteI18n('en'), siteUrl: '' });
    expect(de.title).not.toBe(en.title);
  });
});
