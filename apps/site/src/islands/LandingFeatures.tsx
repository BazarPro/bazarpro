import { LandingFeatures as Features } from '@app/pages/public/landing/components/LandingFeatures';
import type { Locale } from '@app/shared/constants';
import { IslandRoot } from './IslandRoot';

export const NAMESPACES = ['common', 'landing', 'organizer', 'records', 'account'] as const;

/** The features as tabs with animated demos (short on the start page). */
export default function LandingFeatures({
  locale,
  compact = false,
}: {
  locale: Locale;
  compact?: boolean;
}) {
  return (
    <IslandRoot locale={locale} namespaces={NAMESPACES}>
      <Features compact={compact} />
    </IslandRoot>
  );
}
