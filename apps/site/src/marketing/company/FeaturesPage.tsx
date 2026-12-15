import type { ReactNode } from 'react';
import { LandingCTA } from '../landing/components/LandingCTA';
import { LandingFeatures } from '../landing/components/LandingFeatures';
import { MarketingHero } from '@app/components/marketing/MarketingHero';
import { UniversalLabelSection } from './components/UniversalLabelSection';
import { CardPaymentSection } from './components/CardPaymentSection';
import { Trans, useTranslation } from 'react-i18next';

/**
 * The page without head and footer, which the marketing site (apps/site) brings itself, and
 * there with the feature tabs as an island of its own.
 */
export function FeaturesContent({
  features = <LandingFeatures />,
  payment,
  game,
}: {
  features?: ReactNode;
  payment?: ReactNode;
  game?: ReactNode;
}) {
  const { t } = useTranslation(['company', 'landing']);

  return (
    <main className="flex-grow">
      <MarketingHero
        eyebrow={t('featuresPage.eyebrow')}
        title={
          <Trans
            i18nKey="featuresPage.title"
            ns="company"
            components={{ highlight: <span className="text-primary" /> }}
          />
        }
      >
        {t('featuresPage.intro')}
      </MarketingHero>
      {features}
      <UniversalLabelSection game={game} />
      <CardPaymentSection payment={payment} />
      <LandingCTA />
    </main>
  );
}
