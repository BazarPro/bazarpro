import { useTranslation } from 'react-i18next';
import { useChange } from '../../hooks/useChange';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useQueryResult } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { formatBerlinRange } from '../../shared/berlinTime';
import { slotLabel } from '../../shared/timeSlots';
import { Notice } from '../ui/notice';
import { AttendeeRow } from './AttendeeRow';

export type BookingSearch = { text: string } | { sellerId: Id<'users'> };

/** The bookings of whoever stands at the door, found by a code, a name or their ID, to tick off. */
export function FoundBookings({
  eventId,
  search,
  directSale,
}: {
  eventId: Id<'events'>;
  search: BookingSearch;
  directSale: boolean;
}) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  const { t: tEvents } = useTranslation('events', { keyPrefix: 'slots.purpose' });
  const { value: found, failed } = useQueryResult(api.slots.find, { eventId, ...search });
  const { run, busy } = useChange();

  // Not "not found": whoever stands there may well have a booking
  if (failed) return <Notice variant="warning">{t('findFailed')}</Notice>;
  if (!found) return null;
  if (!found.length) return <p className="text-sm text-muted-foreground">{t('notFound')}</p>;
  return (
    <>
      <p className="sr-only">{t('found', { count: found.length })}</p>
      <ul className="divide-y rounded-md border">
        {found.map((attendee) => (
          <AttendeeRow
            key={attendee._id}
            eventId={eventId}
            attendee={attendee}
            detail={`${tEvents(slotLabel(attendee.purpose, directSale))} · ${formatBerlinRange(attendee.start, attendee.end, sharedLocale())}`}
            run={run}
            busy={busy}
          />
        ))}
      </ul>
    </>
  );
}
