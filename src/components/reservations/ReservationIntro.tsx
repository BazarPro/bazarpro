import { CalendarClock, ShoppingBag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDayTime } from '../../i18n/format';
import {
  getReservationState,
  reservationsEndTooEarly,
  type StoredEventFeatures,
} from '../../shared/eventFeatures';
import { InfoTip } from '../ui/info-tip';
import { Notice } from '../ui/notice';

/**
 * Above the items: that they can be reserved, until when, or from when on. An empty list does
 * not invite to choose (#463): it says that items can be reserved once they are there, or
 * nothing when they come too late for that.
 */
export function ReservationIntro({
  event,
  now,
  empty,
}: {
  event: {
    startDate: number;
    endDate: number;
    features?: StoredEventFeatures;
    sellerLogistics?: { dropoffStart?: number };
  };
  now: number;
  /** Nothing is on offer */
  empty: boolean;
}) {
  const { t } = useTranslation('reservations');
  const { open, opensAt, closesAt, pickupUntil } = getReservationState(event, now);
  if (empty && (now >= closesAt || reservationsEndTooEarly(event))) return null;
  if (open && empty) {
    return (
      <Notice className="mb-6" icon={ShoppingBag}>
        {t('intro.empty', { until: formatDayTime(closesAt) })}
      </Notice>
    );
  }
  if (open) {
    return (
      <Notice
        className="mb-6"
        icon={ShoppingBag}
        title={
          <>
            {t('intro.title')} <InfoTip className="-my-1">{t('intro.onlyThere')}</InfoTip>
          </>
        }
      >
        {closesAt === pickupUntil
          ? t('intro.textSame', { until: formatDayTime(closesAt) })
          : t('intro.text', { until: formatDayTime(closesAt), pickup: formatDayTime(pickupUntil) })}
      </Notice>
    );
  }
  if (opensAt === undefined || now >= opensAt) return null;
  return (
    <Notice className="mb-6" icon={CalendarClock}>
      {t('intro.notYet', { from: formatDayTime(opensAt) })}
    </Notice>
  );
}
