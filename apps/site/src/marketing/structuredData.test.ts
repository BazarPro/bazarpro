import { describe, expect, it } from 'vitest';
import { siteI18n } from '../lib/i18n';
import { faqPage, organization, softwareApplication } from './structuredData';

describe('structured data', () => {
  it('takes the i18n instance and address of the marketing site', () => {
    const english = siteI18n('en');
    const app = softwareApplication({ i18n: english, siteUrl: 'https://site.test' }, ['Labels']);
    expect(app.inLanguage).toBe('en');
    expect(app.url).toBe('https://site.test');
    expect(app.description).toBe(english.t('meta.appDescription', { ns: 'landing' }));
    expect(app.featureList).toEqual(['Labels']);
    expect(app.description).not.toBe(siteI18n('de').t('meta.appDescription', { ns: 'landing' }));
    expect(organization({ siteUrl: 'https://site.test' }).logo).toBe('https://site.test/logo.png');
  });

  it('lists questions and answers of a FAQ', () => {
    const faq = faqPage([{ question: 'Was kostet es?', answer: 'Nichts.' }]);
    expect(faq.mainEntity).toEqual([
      {
        '@type': 'Question',
        name: 'Was kostet es?',
        acceptedAnswer: { '@type': 'Answer', text: 'Nichts.' },
      },
    ]);
  });
});
