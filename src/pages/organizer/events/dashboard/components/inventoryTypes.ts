import type { Doc, Id } from '../../../../../lib/api/types';
import type { SaleInfo } from '../../../../../lib/api/types';

export type ProductWithStatus = Doc<'products'> & {
  eventProductId: Id<'eventProducts'>;
  status: string;
  discountPercent?: number;
  locationCategoryId?: Id<'eventLocationCategories'>;
  locationLabel?: string;
  internalNote?: string;
  moderation?: { reason: string };
  /** Sold items: what the buyer paid and how the price came about. */
  sale?: SaleInfo;
  pendingPaid?: number;
  pendingChange?: boolean;
  /** Returned by the nightly cron after the bazaar, not by a person (#305) */
  autoReturnedAt?: number;
  /** Returned by settling the seller (#411) */
  returnedBySettlement?: boolean;
  /** The seller leaves it to the bazaar as a donation when it does not sell (#423) */
  donationReleased?: boolean;
  /** The mark on its label does not fit that choice any more */
  donationLabelOutdated?: boolean;
  /** The team did not find it when giving back what was not sold (#495) */
  missing?: boolean;
  /** Taken in, and somebody reserved it or agreed a price */
  reserved?: boolean;
};
