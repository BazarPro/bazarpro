import { MarketingPageFrame } from '../../../components/marketing/MarketingPageFrame';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { SortMarkBadge } from '../../../components/sellers/SortMarkBadge';
import { Button } from '../../../components/ui/button';
import { useMarketing } from '../../../components/marketing/marketingEnv';
import { scrollToSection } from '../../../components/marketing/scrollToSection';
import { DEMO_URL } from '../../../lib/links';
import { LandingCTA } from '../landing/components/LandingCTA';
import { MarketingHero, SectionHeading } from './components/MarketingHero';
import { SortingGame } from './components/SortingGame';
import { SORT_PATTERNS } from '../../../shared/sortCode';

/** Any code gives a realistic mark; this one has a clear digit and two colored fields. */
const EXAMPLE_CODE = 66_643;
/** The same mark for a second seller of a bazaar: with the extra letter (SORT_PATTERNS) */
const TWICE_CODE = EXAMPLE_CODE + SORT_PATTERNS;

const PARTS = ['pile', 'letter', 'basket'] as const;

/** How universal labels work, with a heap of labels to sort back as a small game. */
export function LabelsPage() {
  return (
    <MarketingPageFrame page="/labels">
      <LabelsContent />
    </MarketingPageFrame>
  );
}

/**
 * The page without head and footer, which the marketing site (apps/site) brings itself, and
 * there with the game as an island of its own.
 */
export function LabelsContent({ game = <SortingGame /> }: { game?: ReactNode }) {
  const { t } = useTranslation(['company', 'landing']);
  const { isDemoMode } = useMarketing();

  return (
    <>
      <main className="flex-grow">
        <MarketingHero
          eyebrow={t('labelsPage.eyebrow')}
          title={
            <Trans
              i18nKey="labelsPage.title"
              ns="company"
              components={{ highlight: <span className="marketing-highlight" /> }}
            />
          }
          actions={
            <>
              <Button asChild size="lg" className="h-12 px-6 text-base font-semibold">
                <a href="#sortieren" onClick={scrollToSection}>
                  <ArrowDown /> {t('labelsPage.play')}
                </a>
              </Button>
              {!isDemoMode && (
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="h-12 px-6 text-base font-semibold"
                >
                  <a href={DEMO_URL} target="_blank" rel="noopener">
                    {t('labelsPage.demo')} <ArrowUpRight />
                  </a>
                </Button>
              )}
            </>
          }
        >
          {t('labelsPage.intro')}
        </MarketingHero>

        {/* The mark, part by part */}
        <section className="pb-14 sm:pb-20">
          <div className="container mx-auto max-w-5xl px-4">
            <SectionHeading
              eyebrow={t('labelsPage.anatomy.eyebrow')}
              title={t('labelsPage.anatomy.title')}
            >
              {t('labelsPage.anatomy.text')}
            </SectionHeading>
            <div className="grid items-center gap-10 md:grid-cols-2 md:gap-14">
              <div className="relative mx-auto w-full max-w-sm px-6">
                <SortMarkBadge code={EXAMPLE_CODE} className="h-auto w-full drop-shadow-md" />
                {/* Numbers beside the parts they name */}
                <Marker number={1} className="left-0 top-[22%]" />
                <Marker number={2} className="left-0 top-[66%]" />
                <Marker number={3} className="right-0 top-[44%]" />
              </div>
              <ol className="space-y-6">
                {PARTS.map((part, index) => (
                  <li key={part} className="flex gap-4">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary font-display font-extrabold text-primary-foreground">
                      {index + 1}
                    </span>
                    <div>
                      <h3 className="font-semibold">{t(`labelsPage.anatomy.${part}.title`)}</h3>
                      <p className="text-pretty text-muted-foreground">
                        {t(`labelsPage.anatomy.${part}.text`)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            {/* The extra letter: only when two sellers of a bazaar share a mark */}
            <p className="mx-auto mt-10 flex max-w-2xl items-center gap-4 rounded-2xl border bg-card p-4 text-sm text-pretty text-muted-foreground">
              <span className="shrink-0 rounded-md bg-white p-1 ring-1 ring-black/10">
                <SortMarkBadge code={TWICE_CODE} className="h-16" />
              </span>
              {t('labelsPage.anatomy.twice')}
            </p>
          </div>
        </section>

        <section id="sortieren" className="scroll-mt-20 bg-muted/40 py-14 sm:py-20">
          <div className="container mx-auto max-w-5xl px-4">
            <SectionHeading
              eyebrow={t('labelsPage.game.eyebrow')}
              title={t('labelsPage.game.title')}
            >
              {t('labelsPage.game.text')}
            </SectionHeading>
            {game}
          </div>
        </section>
      </main>

      <LandingCTA />
    </>
  );
}

function Marker({ number, className }: { number: number; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-primary font-display text-sm font-extrabold text-primary-foreground shadow-md ring-4 ring-background ${className}`}
    >
      {number}
    </span>
  );
}
