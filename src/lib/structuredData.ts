import type { i18n as I18n } from 'i18next';
import { GITHUB_URL } from './links';
import i18n from '../i18n';
import { getSiteUrl } from './seo';

/** schema.org data for the marketing pages (rich results in search engines). */

/**
 * The marketing site (apps/site) renders every language in one build, each with its own
 * i18n instance, and knows its address from its configuration; the app uses its own.
 */
export interface StructuredDataContext {
  i18n?: I18n;
  siteUrl?: string;
}

export function softwareApplication(
  featureList?: string[],
  { i18n: texts = i18n, siteUrl = getSiteUrl() }: StructuredDataContext = {}
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'BazarPro',
    url: siteUrl,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, Android, iOS',
    inLanguage: texts.resolvedLanguage ?? 'de',
    description: texts.t('meta.appDescription', { ns: 'landing' }),
    isAccessibleForFree: true,
    license: 'https://opensource.org/licenses/MIT',
    codeRepository: GITHUB_URL,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    ...(featureList ? { featureList } : {}),
  };
}

export function organization({ siteUrl = getSiteUrl() }: StructuredDataContext = {}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'BazarPro',
    url: siteUrl,
    logo: `${siteUrl}/logo.png`,
    sameAs: [GITHUB_URL],
  };
}

export function faqPage(entries: { question: string; answer: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: entries.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}
