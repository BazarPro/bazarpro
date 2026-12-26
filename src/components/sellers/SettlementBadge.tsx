import { CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { VendorWithCalculations } from '../../lib/api/types';
import { Badge } from '../ui/badge';

/** Where the seller stands in the settlement; green once there is nothing left to do. */
export function SettlementBadge({ vendor }: { vendor: VendorWithCalculations }) {
  const { t } = useTranslation('organizer');
  const { settlement, hasMoney } = vendor;
  if (settlement === 'settled' || settlement === 'clear') {
    return (
      <Badge variant="success" className="gap-1.5 whitespace-nowrap">
        <CheckCircle2 className="h-3 w-3" />{' '}
        {hasMoney ? t('sellers.paid') : t('sellers.nothingOpen')}
      </Badge>
    );
  }
  // The usual states: quiet text, only what happened stands out
  return (
    <span className="whitespace-nowrap text-sm text-muted-foreground">
      {settlement === 'itemsLeft'
        ? t('sellers.itemsLeft')
        : settlement === 'nothingHandedIn'
          ? t('sellers.nothingHandedIn')
          : t('sellers.open')}
    </span>
  );
}
