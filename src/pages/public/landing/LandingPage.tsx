import { APP_CARD_PARTS } from '../../../components/events/appCardParts';
import { usePublicQuery } from '../../../hooks/usePublicQuery';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../../../lib/api/functions';
import { MarketingPageFrame } from '../../../components/marketing/MarketingPageFrame';
import { LandingCardPayment } from './components/LandingCardPayment';
import { LandingCTA } from './components/LandingCTA';
import { LandingEventsSection } from './components/LandingEventsSection';
import { LandingFeatures } from './components/LandingFeatures';
import { LandingHero } from './components/LandingHero';
import { LandingKinds } from './components/LandingKinds';
import { LandingLabels } from './components/LandingLabels';
import './landing.css';

/** Wrapper of the start page, also on the marketing site (apps/site) */
export const LANDING_CLASS =
  'min-h-screen overflow-x-clip bg-background selection:bg-primary selection:text-primary-foreground';

export function LandingPage() {
  const [includePast, setIncludePast] = useState(false);
  const publicEvents = usePublicQuery(api.events.get, { includePast });
  const categories = usePublicQuery(api.categories.getAllCategories, {});

  // The focus moves along, so keyboard and screen reader users land there too
  function showEvents() {
    const section = document.getElementById('events-section');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    section?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
    section?.focus({ preventScroll: true });
  }
  // `/#events-section`, e.g. from /browse-events without an account: straight to the list
  useEffect(() => {
    if (window.location.hash === '#events-section') showEvents();
  }, []);

  return (
    <MarketingPageFrame page="/" className={LANDING_CLASS}>
      <LandingContent
        events={
          <LandingEventsSection
            events={publicEvents}
            categories={categories}
            includePast={includePast}
            onIncludePastChange={setIncludePast}
            card={APP_CARD_PARTS}
          />
        }
      />
    </MarketingPageFrame>
  );
}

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
    <>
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
    </>
  );
}
