import { BadgePercent, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button';
import { StickyActionBar } from '../ui/sticky-action-bar';

/**
 * What is selected in the seller list and what to do with it (#443). The filter may change
 * meanwhile: the selection stays, and the bar says how many of it the list does not show.
 */
export function SellerSelectionBar({
  count,
  hidden,
  moreHits,
  onSelectHits,
  onClear,
  onAssign,
  onStop,
}: {
  count: number;
  /** Selected, but not in the list right now */
  hidden: number;
  /** The filter has hits not selected yet */
  moreHits: boolean;
  onSelectHits: () => void;
  onClear: () => void;
  onAssign: () => void;
  onStop: () => void;
}) {
  const { t } = useTranslation('organizer');
  return (
    <StickyActionBar variant="form">
      <div className="min-w-0 flex-1 basis-40 text-sm" aria-live="polite">
        <div className="font-medium">{t('sellerSelection.count', { count })}</div>
        {hidden > 0 && (
          <div className="text-xs text-muted-foreground">
            {t('sellerSelection.hidden', { count: hidden })}
          </div>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="order-1 shrink-0 sm:order-last"
        aria-label={t('sellerSelection.stop')}
        title={t('sellerSelection.stop')}
        onClick={onStop}
      >
        <X className="size-4" />
      </Button>
      <div className="flex flex-wrap items-center gap-2 max-sm:order-2 max-sm:w-full">
        {moreHits && (
          <Button variant="outline" size="sm" className="h-9" onClick={onSelectHits}>
            {t('sellerSelection.all')}
          </Button>
        )}
        {count > 0 && (
          <Button variant="ghost" size="sm" className="h-9" onClick={onClear}>
            {t('sellerSelection.clear')}
          </Button>
        )}
        <Button size="sm" className="h-9 max-sm:w-full" disabled={count === 0} onClick={onAssign}>
          <BadgePercent className="size-4" /> {t('sellerSelection.assign')}
        </Button>
      </div>
    </StickyActionBar>
  );
}
