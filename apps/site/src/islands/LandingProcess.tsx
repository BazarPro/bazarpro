import { LandingProcess as Process } from '@app/pages/public/landing/components/LandingProcess';
import type { Locale } from '@app/shared/constants';
import { IslandRoot } from './IslandRoot';

export const NAMESPACES = ['common', 'landing', 'records', 'account'] as const;

/** The steps of a bazaar as a carousel that runs on its own. */
export default function LandingProcess({ locale }: { locale: Locale }) {
  return (
    <IslandRoot locale={locale} namespaces={NAMESPACES}>
      <Process />
    </IslandRoot>
  );
}
