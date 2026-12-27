import { useNowPassing } from '../../hooks/useNowPassing';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { resolveEventFeatures } from '../../shared/eventFeatures';
import { bookable, slotLabel, type ScheduledEvent } from '../../shared/timeSlots';

export type BookedEvent = ScheduledEvent & { _id: Id<'events'>; title: string; location: string };

/** For the drop-off and the pickup: what the seller booked and what is open to them. */
export function useOwnSlots(event: BookedEvent, takesPart = true) {
  const { timeSlots, directSale } = resolveEventFeatures(event);
  const data = useQuery(
    api.slots.forEvent,
    timeSlots && takesPart ? { eventId: event._id } : 'skip'
  );
  const now = useNowPassing(data?.slots.map((slot) => slot.end) ?? []);
  return (['dropoff', 'pickup'] as const).flatMap((purpose) => {
    const slots = (data?.slots ?? []).filter((slot) => slot.purpose === purpose);
    const booking = data?.mine.find((own) => own.purpose === purpose);
    const booked = booking && slots.find((slot) => slot._id === booking.slotId);
    const open = bookable(slots, now);
    if (!open.length && !booked) return [];
    return [{ purpose, label: slotLabel(purpose, directSale), booking, booked, open, now }];
  });
}
