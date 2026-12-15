import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { faqPage, organization, softwareApplication } from './structuredData';

describe('structured data', () => {
  it('uses the language and address of the app by default', async () => {
    await i18n.changeLanguage('de');
    const app = softwareApplication(['Etiketten']);
    expect(app.inLanguage).toBe('de');
    expect(app.featureList).toEqual(['Etiketten']);
    expect(app.description).toBe(i18n.t('meta.appDescription', { ns: 'landing' }));
  });

  it('takes the i18n instance and address of the marketing site', async () => {
    await i18n.changeLanguage('de');
    const english = i18n.cloneInstance({ lng: 'en' });
    const app = softwareApplication(undefined, { i18n: english, siteUrl: 'https://site.test' });
    expect(app.inLanguage).toBe('en');
    expect(app.url).toBe('https://site.test');
    expect(app.description).toBe(english.t('meta.appDescription', { ns: 'landing' }));
    expect(app.description).not.toBe(i18n.t('meta.appDescription', { ns: 'landing' }));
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
