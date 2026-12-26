import type { Id } from '../../../../../lib/api/types';
import { settlementEndsAt } from '../../../../../lib/settlementTime';
import type { ProductWithStatus } from './inventoryTypes';

/**
 * Items left over after the bazaar (#305): still available, of sellers not paid out yet.
 * The team may return them at once from the "…" menu; otherwise the cron does the night
 * after the bazaar and its pickup. Items released as a donation wait for a person (#423).
 */
export function leftoversOf(
  products: ProductWithStatus[] | undefined,
  isVendorPaid: (vendorId: Id<'users'>) => boolean,
  endDate: number | undefined,
  now: number
): ProductWithStatus[] {
  if (!products || endDate === undefined) return [];
  if (endDate >= now || settlementEndsAt(endDate) <= now) return [];
  return products.filter(
    (p) => p.status === 'available' && !p.donationReleased && !isVendorPaid(p.vendorId)
  );
}
