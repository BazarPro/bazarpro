import { useMemo } from 'react';
import { countItems } from '../../../../../components/sellers/details/sellerSteps';
import type { Id } from '../../../../../lib/api/types';
import { workTimes } from '../../../../../lib/sellerWork';
import { useInventory } from '../components/useInventory';

/** One seller of the bazaar with their items; `vendor` undefined: not at this bazaar */
export function useSeller(eventId: Id<'events'>, sellerId: Id<'users'>) {
  const inventory = useInventory(eventId);
  const { event, products, vendors, vendorById, now } = inventory;
  const vendor = vendorById.get(sellerId);
  const items = useMemo(
    () => products?.filter((product) => product.vendorId === sellerId),
    [products, sellerId]
  );
  const counts = useMemo(() => countItems(items ?? []), [items]);
  const times = workTimes(event?.endDate, now);
  const unconfirmed = (vendor?.itemsUnconfirmed ?? 0) > 0;
  // What only the nightly cron marked as returned is still there, too
  const unsold = (items ?? []).filter(
    (item) =>
      item.status === 'available' ||
      (unconfirmed &&
        item.status === 'returned' &&
        item.autoReturnedAt !== undefined &&
        !item.missing)
  );
  return {
    inventory,
    vendor,
    items: items ?? [],
    counts,
    times,
    unsold,
    /** Once the bazaar is over */
    toReturn: times.over && !times.closed ? unsold : [],
    isLoading:
      inventory.access.isLoading || (inventory.access.canManage && (!vendors || !items || !event)),
  };
}

export type SellerAtDesk = ReturnType<typeof useSeller>;
