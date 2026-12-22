import type { ReactNode } from 'react';
import { AboutContent } from '../marketing/company/AboutPage';
import { BazaarTypeContent } from '../marketing/company/BazaarTypePage';
import { ComparisonContent } from '../marketing/company/ComparisonPage';
import { FeaturesContent } from '../marketing/company/FeaturesPage';
import { PricingContent } from '../marketing/company/PricingPage';
import { SwitchContent } from '../marketing/company/SwitchPage';
import { LandingContent } from '../marketing/landing/LandingPage';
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

export function Landing({
  locale,
  process,
  events,
  features,
  payment,
}: PageProps & Islands<'process' | 'events' | 'features' | 'payment'>) {
  return (
    <SiteRoot locale={locale}>
      <LandingContent
        process={process ?? null}
        events={events}
        features={features ?? null}
        payment={payment ?? null}
      />
    </SiteRoot>
  );
}

export function Features({
  locale,
  features,
  payment,
  game,
}: PageProps & Islands<'features' | 'payment' | 'game'>) {
  return (
    <SiteRoot locale={locale}>
      <FeaturesContent game={game ?? null} features={features ?? null} payment={payment ?? null} />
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

export function Switch({ locale }: PageProps) {
  return (
    <SiteRoot locale={locale}>
      <SwitchContent />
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
