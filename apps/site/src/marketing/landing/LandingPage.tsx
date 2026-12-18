import type { ReactNode } from 'react';
import { LandingCardPayment } from './components/LandingCardPayment';
import { LandingCTA } from './components/LandingCTA';
import { LandingFeatures } from './components/LandingFeatures';
import { LandingHero } from './components/LandingHero';
import { LandingKinds } from './components/LandingKinds';
import { LandingLabels } from './components/LandingLabels';
import './landing.css';

/** Wrapper of the start page (pages/[...lang]/index.astro) */
export const LANDING_CLASS =
  'min-h-screen overflow-x-clip bg-background selection:bg-primary selection:text-primary-foreground';

interface LandingContentProps {
  /** The upcoming bazaars, live from the API */
  events?: ReactNode;
  /** The animated sections; the marketing site passes them as islands */
  process?: ReactNode;
  features?: ReactNode;
  payment?: ReactNode;
}

/** The start page without head and footer, which the marketing site (apps/site) brings itself. */
export function LandingContent({
  events,
  process,
  payment,
  features = <LandingFeatures compact />,
}: LandingContentProps) {
  return (
    <main>
      <LandingHero demoScene={process} />

      {features}

      <LandingKinds />

      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-14 lg:grid-cols-2 sm:py-20">
        <LandingLabels />
        <LandingCardPayment payment={payment} />
      </div>

      {events && (
        <div id="events-section" tabIndex={-1} className="scroll-mt-16 outline-none">
          {events}
        </div>
      )}

      <LandingCTA />
    </main>
  );
}
