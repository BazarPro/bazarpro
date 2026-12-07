import { ArrowRight, ArrowUpRight, Scale } from 'lucide-react';
import { useMemo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { ItemPhoto } from '../../../components/illustrations/ItemIllustrations';
import { Footer } from '../../../components/layout/Footer';
import { Seo } from '../../../components/seo/Seo';
import { Button } from '../../../components/ui/button';
import { useFeatureFlags } from '../../../hooks/useFeatureFlags';
import { useLocalizedPath } from '../../../i18n/useLocale';
import { EVENT_TYPES, type EventTypeId } from '../../../lib/eventTypes';
import { DEMO_URL, docsUrl } from '../../../lib/links';
import { faqPage, softwareApplication } from '../../../lib/structuredData';
import { BAZAAR_TYPE_PAGES, COMPARISON_PAGE } from '../../../shared/localizedRoutes';
import { LandingCTA } from '../landing/components/LandingCTA';
import { FaqList } from './components/FaqList';
import { MarketingHero, SectionHeading } from './components/MarketingHero';
import { useStartActions } from './components/useStartActions';

const STEPS = ['prepare', 'labels', 'sale', 'payout'] as const;

/** Questions per kind of bazaar: texts at company.bazaarPages.<kind>.faq.<id> */
const FAQ: Record<EventTypeId, string[]> = {
  kidsBazaar: ['cost', 'numbers', 'hardware', 'offline'],
  clothingBazaar: ['cost', 'fleaMarket', 'photos', 'unsold'],
  skiBazaar: ['cost', 'negotiate', 'questions', 'hardware'],
  bikeExchange: ['cost', 'police', 'clubs', 'hardware', 'cards'],
};

/** Guides in the documentation, where there is one for the kind */
const GUIDES: Partial<Record<EventTypeId, string>> = {
  kidsBazaar: '/ratgeber/kinderbasar-organisieren/',
  bikeExchange: '/ratgeber/fahrradboerse-organisieren/',
};

/**
 * A page for one kind of bazaar, under the words people search for (`/kinderbasar`,
 * `/fahrradboerse`): how it runs with BazarPro, questions, and a start with its template.
 */
export function BazaarTypePage({ type }: { type: EventTypeId }) {
  const { t, i18n } = useTranslation(['company', 'organizer', 'landing']);
  const { isAuthenticated, goToOrganizer, goToSeller } = useStartActions();
  const { isDemoMode } = useFeatureFlags();
  const navigate = useNavigate();
  const localized = useLocalizedPath();
  const kind = EVENT_TYPES.find((entry) => entry.id === type)!;
  const key = `bazaarPages.${type}`;
  const guide = GUIDES[type];

  const faq = useMemo(
    () =>
      FAQ[type].map((id) => ({
        question: t(`${key}.faq.${id}.question` as never),
        answer: t(`${key}.faq.${id}.answer` as never),
      })),
    [t, key, type]
  );
  const jsonLd = useMemo(() => [softwareApplication(), faqPage(faq)], [faq]);

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-background">
      <Seo
        title={t(`${key}.seoTitle` as never)}
        description={t(`${key}.seoDescription` as never)}
        canonical={BAZAAR_TYPE_PAGES[type]}
        jsonLd={jsonLd}
      />
      <main className="flex-grow">
        <MarketingHero
          eyebrow={t(`${key}.eyebrow` as never)}
          title={
            <Trans
              i18nKey={`${key}.title` as never}
              ns="company"
              components={{ highlight: <span className="text-primary" /> }}
            />
          }
          actions={
            <>
              {/* Opens the creation wizard with this template, also without an account */}
              <Button
                size="lg"
                className="group h-12 px-6 text-base font-semibold"
                onClick={() => navigate(`/events/new?type=${type}`)}
              >
                {t('bazaarPages.start')}
                <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Button>
              {!isDemoMode && (
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="h-12 px-6 text-base font-semibold"
                >
                  <a href={DEMO_URL} target="_blank" rel="noopener">
                    {t('bazaarPages.demo')} <ArrowUpRight />
                  </a>
                </Button>
              )}
            </>
          }
        >
          {t(`${key}.intro` as never)}
          <span className="mt-4 block text-sm font-semibold text-primary">
            {t('bazaarPages.free')}
          </span>
        </MarketingHero>

        <div className="container mx-auto max-w-4xl px-4 pb-20 sm:pb-24">
          <ItemPhoto
            kind={kind.item}
            className="aspect-[16/9] overflow-hidden rounded-[2rem] border shadow-sm sm:aspect-[16/7]"
          />
        </div>

        <section className="pb-20 sm:pb-24">
          <div className="container mx-auto max-w-5xl px-4">
            <SectionHeading
              eyebrow={t('bazaarPages.stepsEyebrow')}
              title={t('bazaarPages.stepsTitle')}
            />
            <ol className="grid gap-4 sm:grid-cols-2">
              {STEPS.map((step, index) => (
                <li key={step} className="flex gap-4 rounded-[1.5rem] border bg-card p-6 shadow-xs">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary font-display font-extrabold text-primary-foreground">
                    {index + 1}
                  </span>
                  <div>
                    <h2 className="mb-1 text-lg font-bold">
                      {t(`${key}.steps.${step}.title` as never)}
                    </h2>
                    <p className="text-pretty leading-relaxed text-muted-foreground">
                      {t(`${key}.steps.${step}.text` as never)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            {guide && (
              <p className="mt-8 text-center">
                <a
                  href={docsUrl(i18n.resolvedLanguage, guide)}
                  target="_blank"
                  rel="noopener"
                  className="font-semibold text-primary underline-offset-4 hover:underline"
                >
                  {t('bazaarPages.guide')}
                  <ArrowUpRight className="ml-1 inline h-4 w-4 align-[-2px]" />
                </a>
              </p>
            )}
          </div>
        </section>

        <section className="bg-muted/40 py-20 sm:py-24">
          <div className="container mx-auto px-4">
            <SectionHeading
              eyebrow={t('bazaarPages.faqEyebrow')}
              title={t('bazaarPages.faqTitle')}
            />
            <FaqList entries={faq} />
          </div>
        </section>

        <section className="py-20 sm:py-24">
          <div className="container mx-auto max-w-5xl space-y-10 px-4">
            <div>
              <h2 className="mb-6 text-center text-2xl font-bold tracking-tight">
                {t('bazaarPages.moreTitle')}
              </h2>
              <ul className="grid gap-4 sm:grid-cols-3">
                {EVENT_TYPES.filter((other) => other.id !== type).map((other) => (
                  <li key={other.id}>
                    <Link
                      to={localized(BAZAAR_TYPE_PAGES[other.id])}
                      className="group flex h-full flex-col overflow-hidden rounded-2xl border bg-card shadow-xs transition-shadow hover:shadow-md"
                    >
                      <ItemPhoto kind={other.item} className="aspect-[16/9]" />
                      <span className="flex flex-1 flex-col gap-1 p-4">
                        <span className="flex items-center justify-between gap-2 font-semibold">
                          {t(`organizer:eventTypes.${other.id}.title` as never)}
                          <ArrowRight className="h-4 w-4 shrink-0 text-primary transition-transform group-hover:translate-x-1" />
                        </span>
                        <span className="text-sm text-muted-foreground">
                          {t(`organizer:eventTypes.${other.id}.text` as never)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <ComparisonTeaser />
          </div>
        </section>
      </main>

      <LandingCTA
        isAuthenticated={!!isAuthenticated}
        onOrganizerClick={goToOrganizer}
        onSellerClick={goToSeller}
      />
      <Footer />
    </div>
  );
}

/** Points those who use other bazaar software to the comparison. */
function ComparisonTeaser() {
  const { t } = useTranslation('company');
  const localized = useLocalizedPath();
  return (
    <div className="flex flex-col items-start gap-4 rounded-[1.5rem] border bg-card p-6 shadow-xs sm:flex-row sm:items-center sm:p-8">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Scale className="h-6 w-6" />
      </span>
      <div className="flex-1">
        <h2 className="text-lg font-bold">{t('bazaarPages.comparisonTitle')}</h2>
        <p className="text-pretty text-muted-foreground">{t('bazaarPages.comparisonText')}</p>
      </div>
      <Button asChild variant="outline" className="shrink-0">
        <Link to={localized(COMPARISON_PAGE)}>
          {t('bazaarPages.comparisonLink')} <ArrowRight />
        </Link>
      </Button>
    </div>
  );
}
