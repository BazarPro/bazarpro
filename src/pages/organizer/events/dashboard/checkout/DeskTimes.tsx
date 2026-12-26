import { useTranslation } from 'react-i18next';
import { DiscountPhase } from '../../../../../components/events/DiscountPhase';
import { Notice } from '../../../../../components/ui/notice';
import { useNowPassing } from '../../../../../hooks/useNowPassing';
import { sharedLocale } from '../../../../../i18n/format';
import { formatDateTimeDE } from '../../../../../lib/utils';
import {
  berlinStartOfDay,
  formatBerlinDate,
  formatBerlinTime,
} from '../../../../../shared/berlinTime';
import type { Desk } from './desk';

/**
 * What the time means at the desk: not the day of the bazaar yet, over, or the hours in
 * which sellers lower their prices. Nothing is blocked, as buyers still pay after the end.
 */
export function DeskTimes({ event }: { event: Desk['event'] }) {
  const { t } = useTranslation('organizer');
  const { startDate, endDate } = event ?? {};
  const day = startDate === undefined ? undefined : berlinStartOfDay(startDate);
  const now = useNowPassing([day, endDate]);
  if (!event) return null;
  if (day !== undefined && now < day) {
    return (
      <Notice variant="warning">
        {t('checkout.times.before', { date: formatBerlinDate(startDate!, sharedLocale()) })}
      </Notice>
    );
  }
  if (endDate !== undefined && now > endDate) {
    const today = berlinStartOfDay(endDate) === berlinStartOfDay(now);
    return (
      <Notice variant="warning">
        {t('checkout.times.after', {
          time: today ? formatBerlinTime(endDate) : formatDateTimeDE(endDate),
        })}
      </Notice>
    );
  }
  return <DiscountPhase event={event} />;
}
