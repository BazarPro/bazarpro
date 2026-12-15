import type { i18n as I18n } from 'i18next';
import { GITHUB_URL } from '@app/lib/links';

/** schema.org data for the marketing pages (rich results in search engines). */

/** The site renders every language in one build, each with its own i18n instance. */
export interface StructuredDataContext {
  i18n: I18n;
  /** The address of the site */
  siteUrl: string;
}

export function softwareApplication(
  { i18n: texts, siteUrl }: StructuredDataContext,
  featureList?: string[]
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'BazarPro',
    url: siteUrl,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    inLanguage: texts.resolvedLanguage ?? 'de',
    description: texts.t('meta.appDescription', { ns: 'landing' }),
    isAccessibleForFree: true,
    license: 'https://opensource.org/licenses/MIT',
    codeRepository: GITHUB_URL,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    ...(featureList ? { featureList } : {}),
  };
}

export function organization({ siteUrl }: Pick<StructuredDataContext, 'siteUrl'>) {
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
