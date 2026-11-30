import i18n from '../i18n';
import { dateLocale } from '../i18n/format';

const DAY = 24 * 60 * 60 * 1000;

const formatTime = (timestamp: number) =>
  new Date(timestamp).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

/**
 * "Läuft gerade · bis 19 Uhr", "Heute ab 13 Uhr", "In 3 Tagen": soon enough to say so.
 * `withinDays` says how far ahead it still speaks; the bazaar page says a week, a card in a
 * list only today and tomorrow. `short` leaves out the end time of a running bazaar.
 */
export function whenLabel(
  event: { startDate: number; endDate: number },
  now: number,
  running: boolean,
  { withinDays = 7, short = false }: { withinDays?: number; short?: boolean } = {}
): string | undefined {
  const t = (key: 'running' | 'runningDays' | 'today' | 'tomorrow' | 'inDays', options: object) =>
    i18n.t(`hero.${key}`, { ns: 'events', ...options });
  if (running) {
    // The end time only when it is today; a bazaar over days just runs
    const endsToday =
      !short && new Date(event.endDate - 1).toDateString() === new Date(now).toDateString();
    return endsToday ? t('running', { time: formatTime(event.endDate) }) : t('runningDays', {});
  }
  if (event.startDate < now) return undefined;
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const days = Math.floor((event.startDate - midnight) / DAY);
  if (days > withinDays) return undefined;
  const time = formatTime(event.startDate);
  if (days === 0) return t('today', { time });
  if (days === 1) return t('tomorrow', { time });
  return t('inDays', { count: days });
}
