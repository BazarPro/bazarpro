import { CalendarClock, ShoppingBag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { dateLocale } from '../../i18n/format';
import { getReservationState, type StoredEventFeatures } from '../../shared/eventFeatures';
import { InfoTip } from '../ui/info-tip';
import { Notice } from '../ui/notice';

/** Above the items: that they can be reserved, until when, or from when on. */
export function ReservationIntro({
  event,
  now,
}: {
  event: { startDate: number; endDate: number; features?: StoredEventFeatures };
  now: number;
}) {
  const { t } = useTranslation('reservations');
  const { open, opensAt, closesAt, pickupUntil } = getReservationState(event, now);
  const time = (at: number) =>
    new Date(at).toLocaleString(dateLocale(), {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    });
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
          ? t('intro.textSame', { until: time(closesAt) })
          : t('intro.text', { until: time(closesAt), pickup: time(pickupUntil) })}
      </Notice>
    );
  }
  if (opensAt === undefined || now >= opensAt) return null;
  return (
    <Notice className="mb-6" icon={CalendarClock}>
      {t('intro.notYet', { from: time(opensAt) })}
    </Notice>
  );
}
