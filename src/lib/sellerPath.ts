/** The parts of a seller's page: handing in, settling, and everything else about them */
export const SELLER_VIEWS = ['intake', 'settlement', 'info'] as const;
export type SellerView = (typeof SELLER_VIEWS)[number];

/** The page of one seller at a bazaar; every link to a seller leads there. */
export function sellerPath(eventId: string, sellerId: string, view?: SellerView): string {
  const path = `/events/view/${eventId}/sellers/${encodeURIComponent(sellerId)}`;
  return view ? `${path}?view=${view}` : path;
}

/** The bar "take in, give back, pay out" opens the list on who is still to be done */
export const sellersPath = (eventId: string, filter?: string): string =>
  `/events/view/${eventId}/sellers${filter ? `?filter=${filter}` : ''}`;
