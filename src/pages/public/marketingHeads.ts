import type { i18n as I18n } from 'i18next';
import type { EventTypeId } from '../../lib/eventTypes';
import { faqPage, organization, softwareApplication } from '../../lib/structuredData';
import { BAZAAR_TYPE_PAGES, COMPARISON_PAGE } from '../../shared/localizedRoutes';

/**
 * Title, description and schema.org data of the marketing pages, in one place for the app
 * (components/seo/Seo) and the marketing site (apps/site), which renders every language
 * with an i18n instance of its own and knows its address from its configuration.
 */

/**
 * The marketing pages with a head here. /contact also stays in the app, for self-hosted
 * instances, with their name in the head (ContactPage).
 */
export const MARKETING_PAGES = [
  '/',
  '/features',
  '/labels',
  '/pricing',
  '/about',
  '/contact',
  ...Object.values(BAZAAR_TYPE_PAGES),
  COMPARISON_PAGE,
] as const;

export type MarketingPage = (typeof MARKETING_PAGES)[number];

export interface HeadContext {
  /** The texts in the page's language */
  i18n: I18n;
  /** The address of the site, if not the app's own (lib/seo.getSiteUrl) */
  siteUrl?: string;
}

export interface MarketingHead {
  title: string;
  description: string;
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
}

export interface FaqEntry {
  question: string;
  answer: string;
}

/** What /features lists as the software's features (also schema.org featureList). */
export const FEATURE_LIST = [
  'wizard',
  'registration',
  'listing',
  'labels',
  'scan',
  'cart',
  'offline',
  'cardPayment',
  'discounts',
  'offers',
  'questions',
  'categoryFields',
  'requiredFields',
  'walkIn',
  'notes',
  'emails',
  'reminders',
  'broadcasts',
  'map',
  'settlement',
  'intakeFee',
  'pickupPass',
  'proof',
  'languages',
] as const;

/** Questions per kind of bazaar: texts at company.bazaarPages.<kind>.faq.<id> */
const BAZAAR_FAQ: Record<EventTypeId, string[]> = {
  kidsBazaar: ['cost', 'numbers', 'hardware', 'offline'],
  clothingBazaar: ['cost', 'fleaMarket', 'photos', 'unsold'],
  skiBazaar: ['cost', 'negotiate', 'questions', 'hardware'],
  bikeExchange: ['cost', 'police', 'clubs', 'hardware', 'cards'],
};

/** Where the questions of a page are, in the company texts. */
const FAQ_KEYS: Partial<Record<MarketingPage, { prefix: string; ids: readonly string[] }>> = {
  '/pricing': {
    prefix: 'pricing.faq.items',
    ids: ['free', 'useCases', 'commission', 'hardware', 'cards', 'universalLabels', 'selfHost'],
  },
  [COMPARISON_PAGE]: {
    prefix: 'comparison.faq',
    ids: ['alternative', 'app', 'devices', 'catch', 'cards'],
  },
  ...Object.fromEntries(
    (Object.entries(BAZAAR_TYPE_PAGES) as [EventTypeId, MarketingPage][]).map(([type, path]) => [
      path,
      { prefix: `bazaarPages.${type}.faq`, ids: BAZAAR_FAQ[type] },
    ])
  ),
};

/** The questions a page answers, shown on it and named to search engines. */
export function marketingFaq(page: MarketingPage, texts: I18n): FaqEntry[] {
  const keys = FAQ_KEYS[page];
  if (!keys) return [];
  const t = texts.getFixedT(texts.language, 'company');
  return keys.ids.map((id) => ({
    question: t(`${keys.prefix}.${id}.question` as never),
    answer: t(`${keys.prefix}.${id}.answer` as never),
  }));
}

const BAZAAR_TYPE_OF_PAGE = Object.fromEntries(
  Object.entries(BAZAAR_TYPE_PAGES).map(([type, path]) => [path, type as EventTypeId])
) as Record<string, EventTypeId>;

export function marketingHead(page: MarketingPage, context: HeadContext): MarketingHead {
  const { i18n: texts } = context;
  const t = texts.getFixedT(texts.language, 'company');
  const faq = () => faqPage(marketingFaq(page, texts));
  const app = (featureList?: string[]) => softwareApplication(featureList, context);

  switch (page) {
    case '/': {
      const landing = texts.getFixedT(texts.language, 'landing');
      return {
        title: landing('seo.title'),
        description: landing('seo.description'),
        jsonLd: [app(), organization(context)],
      };
    }
    case '/features':
      return {
        title: t('featuresPage.seoTitle'),
        description: t('featuresPage.seoDescription'),
        jsonLd: app(FEATURE_LIST.map((id) => t(`featuresPage.list.${id}`))),
      };
    case '/labels':
      return { title: t('labelsPage.seoTitle'), description: t('labelsPage.seoDescription') };
    case '/pricing':
      return {
        title: t('pricing.seoTitle'),
        description: t('pricing.seoDescription'),
        jsonLd: [app(), faq()],
      };
    case '/about':
      return {
        title: t('about.seoTitle'),
        description: t('about.seoDescription'),
        jsonLd: [organization(context), app()],
      };
    case '/contact':
      return {
        title: t('contact.seoTitle', { brand: 'BazarPro' }),
        description: t('contact.seoDescription', { brand: 'BazarPro' }),
      };
    case COMPARISON_PAGE:
      return {
        title: t('comparison.seoTitle'),
        description: t('comparison.seoDescription'),
        jsonLd: [app(), faq()],
      };
    default: {
      const key = `bazaarPages.${BAZAAR_TYPE_OF_PAGE[page]}`;
      return {
        title: t(`${key}.seoTitle` as never),
        description: t(`${key}.seoDescription` as never),
        jsonLd: [app(), faq()],
      };
    }
  }
}
