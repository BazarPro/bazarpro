import { settlementEndsAt } from './settlementTime';

/** What the team's list knows of an item that may stay as a donation (#423). */
interface Donatable {
  status: string;
  donationReleased?: boolean;
  autoReturnedAt?: number;
}

/**
 * Whether the team can record the item as donated now: released by its seller, still at the
 * bazaar, and the bazaar over. What only the nightly cron returned was seen by nobody, so it
 * counts as still there.
 */
export function awaitsDonation(item: Donatable, endDate: number | undefined, now: number): boolean {
  if (!item.donationReleased || endDate === undefined) return false;
  if (endDate >= now || settlementEndsAt(endDate) <= now) return false;
  return isStillThere(item);
}

/** Unsold at the bazaar, as far as a person knows. */
export const isStillThere = (item: Donatable): boolean =>
  item.status === 'available' || (item.status === 'returned' && item.autoReturnedAt !== undefined);

/**
 * The bazaars where a seller can still say what happens to unsold items: they have items there
 * and the settlement runs. The one whose end is nearest comes first, over or not; those that
 * settled with the seller already (`settled`) come last.
 */
export function leftoverEvents<E extends { _id: string; endDate: number }>(
  events: E[],
  products: { eventIds: string[]; sold: boolean }[],
  now: number,
  settled: ReadonlySet<string> = new Set()
): E[] {
  const withItems = new Set(products.filter((p) => !p.sold).flatMap((p) => p.eventIds));
  return events
    .filter((event) => withItems.has(event._id) && settlementEndsAt(event.endDate) > now)
    .sort(
      (a, b) =>
        Number(settled.has(a._id)) - Number(settled.has(b._id)) ||
        Math.abs(a.endDate - now) - Math.abs(b.endDate - now)
    );
}
