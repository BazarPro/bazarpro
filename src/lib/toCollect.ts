import type { api } from './api/functions';
import type { Doc, FunctionReturnType } from './api/types';
import { sellerTimes } from '../shared/eventFeatures';

type SalesGroup = FunctionReturnType<typeof api.purchases.getMySales>[number];
type Item = Pick<
  FunctionReturnType<typeof api.products.getMyProducts>[number],
  '_id' | 'eventIds' | 'sold' | 'donated' | 'eventStatus'
>;

const DAY = 24 * 60 * 60 * 1000;
/** So long after a bazaar its money is the next step; later it stays under "Meine Verkäufe" */
export const COLLECT_WITHIN = 14 * DAY;
/** A bazaar that begins within this time comes before the money of the last one */
const NEAR = 3 * DAY;

export interface ToCollect {
  event: Doc<'events'>;
  /**
   * Money to pick up, fees above the takings to pay, only unsold items left, or money on its
   * way to the bank, where there is nothing to do but wait
   */
  kind: 'money' | 'fee' | 'items' | 'onTheWay';
  /** What is open in €, either way; 0 with items only */
  amount: number;
  /** Unsold items of the seller are still there */
  leftovers: boolean;
  /** The bazaar also pays by bank transfer */
  bankTransfer: boolean;
}

/** Taken in by the team and not sold: it is at a bazaar */
const isThere = (item: Item) =>
  !item.sold &&
  !item.donated &&
  (item.eventStatus === 'available' || item.eventStatus === 'reserved');

/**
 * The bazaar that is over while something of the seller is still there. The last one to end
 * first; nothing once it is settled and the items are back.
 */
export function toCollect(
  events: readonly Doc<'events'>[] | undefined,
  sales: readonly SalesGroup[] | undefined,
  items: readonly Item[] | undefined,
  now: number
): ToCollect | undefined {
  if (!events || !sales) return undefined;
  const current = new Set(events.filter((event) => event.endDate >= now).map(({ _id }) => _id));
  return events
    .filter((event) => event.endDate < now && now - event.endDate < COLLECT_WITHIN)
    .sort((a, b) => b.endDate - a.endDate)
    .flatMap((event): ToCollect[] => {
      const group = sales.find((candidate) => candidate.event._id === event._id);
      if (group?.paid) return [];
      const back = new Set(group?.unsold?.map(({ productId }) => productId));
      const leftovers = !!items?.some(
        (item) =>
          item.eventIds?.includes(event._id) &&
          isThere(item) &&
          !back.has(item._id) &&
          // Its state may be the one at the next bazaar
          !item.eventIds.some((id) => current.has(id as Doc<'events'>['_id']))
      );
      const payout = group?.totals.payout ?? 0;
      const open = Math.abs(payout) >= 0.005;
      if (!open && !leftovers) return [];
      return [
        {
          event,
          kind: !open
            ? 'items'
            : payout < 0
              ? 'fee'
              : group?.transferPending
                ? 'onTheWay'
                : 'money',
          amount: Math.abs(payout),
          leftovers,
          bankTransfer: !!group?.event.bankTransfer,
        },
      ];
    })[0];
}

/** It runs already, or the seller brings their items within the next days */
export const isNear = (event: Doc<'events'>, now: number): boolean =>
  Math.min(event.startDate, sellerTimes(event).dropoffStart ?? event.startDate) - now < NEAR;
