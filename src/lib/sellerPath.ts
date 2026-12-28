/**
 * What is done with one seller: taking in their items, settling them, or everything about them.
 * Each has a page of its own.
 */
export type SellerView = 'intake' | 'settlement';

const PAGES: Record<SellerView, string> = { intake: 'intake', settlement: 'settle' };

/** The page of one seller at a bazaar, or the desk where something is done with them */
export function sellerPath(eventId: string, sellerId: string, view?: SellerView): string {
  return `/events/view/${eventId}/${view ? PAGES[view] : 'sellers'}/${encodeURIComponent(sellerId)}`;
}

/** The items of the bazaar, only those of one seller */
export const sellerItemsPath = (eventId: string, sellerId: string): string =>
  `/events/view/${eventId}/products?seller=${encodeURIComponent(sellerId)}`;

/** The bar "take in, give back, pay out" opens the list on who is still to be done */
export const sellersPath = (eventId: string, filter?: string): string =>
  `/events/view/${eventId}/sellers${filter ? `?filter=${filter}` : ''}`;
