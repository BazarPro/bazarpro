import type { ReactNode } from 'react';
import { AboutContent } from '@app/pages/public/company/AboutPage';
import { BazaarTypeContent } from '@app/pages/public/company/BazaarTypePage';
import { ComparisonContent } from '@app/pages/public/company/ComparisonPage';
import { FeaturesContent } from '@app/pages/public/company/FeaturesPage';
import { LabelsContent } from '@app/pages/public/company/LabelsPage';
import { PricingContent } from '@app/pages/public/company/PricingPage';
import { LandingContent } from '@app/pages/public/landing/LandingPage';
import type { EventTypeId } from '@app/lib/eventTypes';
import type { Locale } from '@app/shared/constants';
import { SiteRoot } from './SiteRoot';

/**
 * The marketing pages of the app, without their head and footer (layouts/Base.astro brings
 * those). Static HTML; the interactive parts come in as islands through Astro slots, which
 * arrive here as props.
 */

interface PageProps {
  locale: Locale;
}

/**
 * Named slots with the islands. Optional for `astro check`, which does not count slots as
 * props; a missing one stays empty rather than falling back to the app's static version.
 */
type Islands<Name extends string> = { [Key in Name]?: ReactNode };

/** `/`; the upcoming bazaars follow with their island (#68, step 4). */
export function Landing({
  locale,
  process,
  features,
}: PageProps & Islands<'process' | 'features'>) {
  return (
    <SiteRoot locale={locale}>
      <LandingContent process={process ?? null} features={features ?? null} />
    </SiteRoot>
  );
}

export function Features({ locale, features }: PageProps & Islands<'features'>) {
  return (
    <SiteRoot locale={locale}>
      <FeaturesContent features={features ?? null} />
    </SiteRoot>
  );
}

export function Labels({ locale, game }: PageProps & Islands<'game'>) {
  return (
    <SiteRoot locale={locale}>
      <LabelsContent game={game ?? null} />
    </SiteRoot>
  );
}

export function Pricing({ locale }: PageProps) {
  return (
    <SiteRoot locale={locale}>
      <PricingContent />
    </SiteRoot>
  );
}

export function About({ locale }: PageProps) {
  return (
    <SiteRoot locale={locale}>
      <AboutContent />
    </SiteRoot>
  );
}

export function Comparison({ locale }: PageProps) {
  return (
    <SiteRoot locale={locale}>
      <ComparisonContent />
    </SiteRoot>
  );
}

export function BazaarType({ locale, type }: PageProps & { type: EventTypeId }) {
  return (
    <SiteRoot locale={locale}>
      <BazaarTypeContent type={type} />
    </SiteRoot>
  );
}
