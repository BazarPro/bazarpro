import { MarketDemo as Demo } from '@app/pages/public/landing/components/MarketDemo';
import type { Locale } from '@app/shared/constants';
import { IslandRoot } from './IslandRoot';

export const NAMESPACES = ['common', 'landing'] as const;

/** The steps of a bazaar as a carousel that runs on its own. */
export default function MarketDemo({ locale }: { locale: Locale }) {
  return (
    <IslandRoot locale={locale} namespaces={NAMESPACES}>
      <Demo />
    </IslandRoot>
  );
}
