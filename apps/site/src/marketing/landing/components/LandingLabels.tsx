import { leadText, sectionTitle } from '@app/components/marketing/headings';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ExampleLabel } from './demo/ExampleLabel';
import { Button } from '@app/components/ui/button';
import { blueButton } from '../../../lib/siteButton';
import { MarketingLink } from '@app/components/marketing/MarketingLink';
import { useMarketing } from '@app/components/marketing/marketingEnv';
import { labelItems } from './demo/labelItems';
import { MarketItem } from '@app/components/illustrations/MarketScene';

/** Universal labels in short, with the way to the page that explains them with a game. */
export function LandingLabels() {
  const { t } = useTranslation('company');
  const { page } = useMarketing();
  return (
    <section className="marketing-reveal flex flex-col gap-7 rounded-[2rem] border bg-gradient-to-br from-primary/10 via-card to-card p-6 sm:p-9">
      <div className="space-y-4">
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">
          {t('labelsPage.teaser.eyebrow')}
        </p>
        <h2 className={sectionTitle}>{t('labelsPage.teaser.title')}</h2>
        <p className={leadText}>{t('labelsPage.teaser.text')}</p>
        <Button
          asChild
          size="lg"
          className={`group h-auto min-h-11 whitespace-normal ${blueButton}`}
        >
          <MarketingLink to={page('/features') + '#universal-labels'}>
            {t('labelsPage.teaser.cta')}
            <ArrowRight className="transition-transform group-hover:translate-x-1" />
          </MarketingLink>
        </Button>
      </div>
      <div
        aria-hidden="true"
        className="order-first mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-6 py-6"
      >
        <MarketItem item={labelItems[0].item} className="h-44 w-full" />
        <div className="w-full -rotate-3 motion-safe:transition-transform motion-safe:hover:rotate-0">
          <ExampleLabel example={labelItems[0]} />
        </div>
      </div>
    </section>
  );
}
