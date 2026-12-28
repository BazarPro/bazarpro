import { useTranslation } from 'react-i18next';
import { formatDateTimeDE } from '../lib/utils';
import { berlinStartOfDay, formatBerlinTime } from '../shared/berlinTime';

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Noch 12 Tage", "Läuft bis 13 Uhr", "Der Verkauf ist vorbei" */
export function useEventMoment(event: { startDate: number; endDate: number }, now: number) {
  const { t } = useTranslation('organizer');
  if (event.endDate < now) return t('band.over');
  if (event.startDate <= now) {
    const today = berlinStartOfDay(event.endDate) === berlinStartOfDay(now);
    const time = today ? formatBerlinTime(event.endDate) : formatDateTimeDE(event.endDate);
    return t('band.running', { time });
  }
  const days = Math.round((berlinStartOfDay(event.startDate) - berlinStartOfDay(now)) / DAY_MS);
  return days === 0
    ? t('band.today', { time: formatBerlinTime(event.startDate) })
    : days === 1
      ? t('band.tomorrow')
      : t('band.days', { count: days });
}
