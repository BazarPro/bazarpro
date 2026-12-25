import { CalendarCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useNowPassing } from '../../hooks/useNowPassing';
import { usePublicQuery } from '../../hooks/usePublicQuery';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import type { Id } from '../../lib/api/types';
import { resolveEventFeatures } from '../../shared/eventFeatures';
import {
  bookable,
  formatSlotTime,
  schedule,
  slotsByDay,
  type ScheduledEvent,
} from '../../shared/timeSlots';
import { Button } from '../ui/button';
import { SLOTS_HASH } from './slotsHash';

/**
 * Every date of the bazaar in one list (#422), with the way to what can be booked (#427).
 * Only when there is more than its own time: that is on top of the page already.
 */
export function EventSchedule({
  event,
  isSeller,
}: {
  event: ScheduledEvent & { _id: Id<'events'> };
  isSeller: boolean;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'slots' });
  const locale = sharedLocale();
  const { timeSlots, extraDates = [] } = resolveEventFeatures(event);
  const slots = usePublicQuery(api.slots.forEvent, timeSlots ? { eventId: event._id } : 'skip');
  const now = useNowPassing(slots?.slots.map((slot) => slot.end) ?? []);
  const open = bookable(slots?.slots ?? [], now);
  if (!extraDates.length && !open.length) return null;

  return (
    <section aria-labelledby="event-schedule" className="rounded-xl border bg-card p-6">
      <h3 id="event-schedule" className="mb-4 text-lg font-semibold">
        {t('schedule')}
      </h3>
      <ol className="space-y-4">
        {slotsByDay(schedule(event), locale).map(({ day, items }) => (
          <li key={day}>
            <p className="text-sm font-semibold">{day}</p>
            <ul className="mt-1.5 space-y-2 border-l-2 border-primary/30 pl-3">
              {items.map((row) => (
                <li key={`${row.kind} ${row.label} ${row.start}`} className="text-sm">
                  <span className="block font-medium break-words">
                    {row.label ??
                      (row.kind === 'bazaar' || row.kind === 'extra'
                        ? t('bazaar')
                        : t(`purpose.${row.kind}`))}
                  </span>
                  <span className="block tabular-nums text-muted-foreground">
                    {formatSlotTime(row.start, row.end, locale)}
                  </span>
                  {row.place && (
                    <span className="block break-words text-muted-foreground">{row.place}</span>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <div className="mt-5 grid gap-2 empty:hidden">
        {open.some((slot) => slot.purpose === 'entry') && (
          <Button asChild>
            <Link to={`/public-events/${event._id}/entry`}>
              <CalendarCheck />
              {t('reserveEntry')}
            </Link>
          </Button>
        )}
        {isSeller && open.some((slot) => slot.purpose !== 'entry') && (
          <Button asChild variant="outline">
            <Link to={SLOTS_HASH}>
              <CalendarCheck />
              {t('bookOwn')}
            </Link>
          </Button>
        )}
      </div>
    </section>
  );
}
