import { MarketingPageFrame } from '../../../components/marketing/MarketingPageFrame';
import { marketingFaq } from '../marketingHeads';
import { ArrowRight, Check, Cloud, Server } from 'lucide-react';
import { useMemo } from 'react';
import { Button } from '../../../components/ui/button';
import { selfHostUrl } from '../../../lib/links';
import { LandingCTA } from '../landing/components/LandingCTA';
import { FaqList } from './components/FaqList';
import { MarketingHero, SectionHeading } from './components/MarketingHero';
import { OpenSourceSection } from './components/OpenSourceSection';
import { MarketingLink } from '../../../components/marketing/MarketingLink';
import { useMarketing } from '../../../components/marketing/marketingEnv';
import { START_PATHS } from '../../../lib/startTargets';
import { Trans, useTranslation } from 'react-i18next';

const HOSTED_FEATURES = ['unlimited', 'labels', 'settlement', 'instant'] as const;

const SELFHOSTED_FEATURES = ['allFeatures', 'ownData', 'ownDomain', 'docker'] as const;

export function PricingPage() {
  return (
    <MarketingPageFrame page="/pricing">
      <PricingContent />
    </MarketingPageFrame>
  );
}

/** The page without head and footer, which the marketing site (apps/site) brings itself. */
export function PricingContent() {
  const { isAuthenticated, registrationOpen, app } = useMarketing();
  const { t, i18n } = useTranslation(['company', 'landing']);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts follow the language
  const faq = useMemo(() => marketingFaq('/pricing', i18n), [i18n, t]);

  return (
    <>
      <main className="flex-grow">
        <MarketingHero
          eyebrow={t('pricing.eyebrow')}
          title={
            <Trans
              i18nKey="pricing.title"
              ns="company"
              components={{ highlight: <span className="marketing-highlight" /> }}
            />
          }
        >
          {t('pricing.intro')}
        </MarketingHero>

        <section className="pb-14 sm:pb-20">
          <div className="container mx-auto grid max-w-5xl gap-6 px-4 md:grid-cols-2">
            <PlanCard
              icon={Cloud}
              name="bazarpro.de"
              tagline={t('pricing.hosted.tagline')}
              priceNote={t('pricing.hosted.priceNote')}
              features={HOSTED_FEATURES.filter((id) => registrationOpen || id !== 'instant').map(
                (id) => t(`pricing.hosted.features.${id}`)
              )}
              highlighted
              action={
                <Button asChild size="lg" className="group h-12 w-full text-base font-semibold">
                  <MarketingLink to={app(START_PATHS.organizer)}>
                    {isAuthenticated
                      ? t('landing:actions.myEvents')
                      : registrationOpen
                        ? t('pricing.hosted.register')
                        : t('pricing.hosted.login')}
                    <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </MarketingLink>
                </Button>
              }
            />
            <PlanCard
              icon={Server}
              name={t('pricing.selfHosted.name')}
              tagline={t('pricing.selfHosted.tagline')}
              priceNote={t('pricing.selfHosted.priceNote')}
              features={SELFHOSTED_FEATURES.map((id) => t(`pricing.selfHosted.features.${id}`))}
              action={
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="h-12 w-full text-base font-semibold"
                >
                  <a
                    href={selfHostUrl(i18n.resolvedLanguage)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('pricing.selfHosted.guide')}
                  </a>
                </Button>
              }
            />
          </div>
        </section>

        <section className="bg-muted/40 py-14 sm:py-20">
          <div className="container mx-auto px-4">
            <SectionHeading eyebrow={t('pricing.faq.eyebrow')} title={t('pricing.faq.title')} />
            <FaqList entries={faq} />
          </div>
        </section>

        <OpenSourceSection />

        <LandingCTA />
      </main>
    </>
  );
}

function PlanCard({
  icon: Icon,
  name,
  tagline,
  priceNote,
  features,
  action,
  highlighted = false,
}: {
  icon: typeof Cloud;
  name: string;
  tagline: string;
  priceNote: string;
  features: string[];
  action: React.ReactNode;
  highlighted?: boolean;
}) {
  return (
    <div
      className={
        highlighted
          ? 'flex flex-col rounded-[2rem] border-2 border-primary bg-card p-7 shadow-xl sm:p-9'
          : 'flex flex-col rounded-[2rem] border bg-card p-7 shadow-sm sm:p-9'
      }
    >
      <div className="mb-6 flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="h-5 w-5" />
        </span>
        <div>
          <h2 className="text-xl font-bold">{name}</h2>
          <p className="text-sm text-muted-foreground">{tagline}</p>
        </div>
      </div>
      <p className="mb-6 text-5xl font-extrabold tracking-tight">
        0 €<span className="ml-2 text-base font-normal text-muted-foreground">{priceNote}</span>
      </p>
      <ul className="mb-8 space-y-3">
        {features.map((feature) => (
          <li key={feature} className="flex items-start gap-3">
            <Check className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto">{action}</div>
    </div>
  );
}
