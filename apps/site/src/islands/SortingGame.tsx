import { SortingGame as Game } from '@app/pages/public/company/components/SortingGame';
import type { Locale } from '@app/shared/constants';
import { IslandRoot } from './IslandRoot';

export const NAMESPACES = ['common', 'company'] as const;

/** The heap of labels to sort back on /features. */
export default function SortingGame({ locale }: { locale: Locale }) {
  return (
    <IslandRoot locale={locale} namespaces={NAMESPACES}>
      <Game />
    </IslandRoot>
  );
}
