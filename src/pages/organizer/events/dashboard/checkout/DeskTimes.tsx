import { useTranslation } from 'react-i18next';
import { DiscountPhase } from '../../../../../components/events/DiscountPhase';
import { Notice } from '../../../../../components/ui/notice';
import { useDismissed } from '../../../../../hooks/useDismissed';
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
 * Each can be closed: the desk needs the room.
 */
export function DeskTimes({ eventId, event }: Pick<Desk, 'eventId' | 'event'>) {
  const { t } = useTranslation('organizer');
  const { startDate, endDate } = event ?? {};
  const day = startDate === undefined ? undefined : berlinStartOfDay(startDate);
  const now = useNowPassing([day, endDate]);
  const phase =
    day !== undefined && now < day
      ? 'before'
      : endDate !== undefined && now > endDate
        ? 'after'
        : 'discount';
  const [dismissed, dismiss] = useDismissed(`desk.${eventId}.${phase}`);
  if (!event || dismissed) return null;
  if (phase === 'before') {
    return (
      <Notice variant="warning" onDismiss={dismiss}>
        {t('checkout.times.before', { date: formatBerlinDate(startDate!, sharedLocale()) })}
      </Notice>
    );
  }
  if (phase === 'after') {
    const today = berlinStartOfDay(endDate!) === berlinStartOfDay(now);
    return (
      <Notice variant="warning" onDismiss={dismiss}>
        {t('checkout.times.after', {
          time: today ? formatBerlinTime(endDate!) : formatDateTimeDE(endDate!),
        })}
      </Notice>
    );
  }
  return <DiscountPhase event={event} onDismiss={dismiss} />;
}
