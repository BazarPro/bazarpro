import { Percent } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useNowPassing } from '../../hooks/useNowPassing';
import { formatDateTimeDE } from '../../lib/utils';
import { berlinStartOfDay, formatBerlinTime } from '../../shared/berlinTime';
import { resolveEventFeatures, type StoredEventFeatures } from '../../shared/eventFeatures';
import { Button } from '../ui/button';
import { InfoTip } from '../ui/info-tip';
import { Notice } from '../ui/notice';

/**
 * Says that the sellers may lower their prices now (#489): from the time the organizer set
 * until the end of the bazaar. Shows nothing at a bazaar without such a time.
 */
export function DiscountPhase({
  event,
  forSeller = false,
  onDismiss,
  className,
}: {
  event: {
    _id?: string;
    title: string;
    features?: Partial<StoredEventFeatures>;
    startDate?: number;
    endDate?: number;
  };
  /** The one who can lower the prices, with the way to the items */
  forSeller?: boolean;
  /** For the team: closes the notice */
  onDismiss?: () => void;
  className?: string;
}) {
  const { t } = useTranslation('events');
  const { discounts, discountStartsAt, maxDiscountPercent } = resolveEventFeatures(event);
  const now = useNowPassing([event.startDate, discountStartsAt, event.endDate]);
  const { startDate = 0, endDate = Infinity } = event;
  if (!discounts || !discountStartsAt) return null;
  const from = Math.max(discountStartsAt, startDate);
  if (now < from || now > endDate) return null;

  const today = berlinStartOfDay(from) === berlinStartOfDay(now);
  const title = t('discountPhase.since', {
    time: today ? formatBerlinTime(from) : formatDateTimeDE(from),
    percent: maxDiscountPercent,
  });
  return forSeller ? (
    <Notice
      icon={Percent}
      className={className}
      title={`${event.title}: ${title}`}
      action={
        <Button asChild size="sm" variant="outline">
          <Link to="/my-products" state={{ filterEvent: event._id }}>
            {t('discountPhase.toItems')}
          </Link>
        </Button>
      }
      data-testid="discount-phase"
    >
      {t('discountPhase.seller')}
    </Notice>
  ) : (
    <Notice icon={Percent} className={className} onDismiss={onDismiss} data-testid="discount-phase">
      <span className="font-medium">{title}</span>{' '}
      <InfoTip className="text-current">{t('discountPhase.info')}</InfoTip>
    </Notice>
  );
}
