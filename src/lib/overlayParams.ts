/** Opens the details of a seller over the seller list: /events/view/<bazaar>/sellers?seller=<id> */
export const SELLER_PARAM = 'seller';

/** The search part of an address without what only opens something over the page. */
export function searchOfPage(search: string): string {
  const params = new URLSearchParams(search);
  if (!params.has(SELLER_PARAM)) return search;
  params.delete(SELLER_PARAM);
  const rest = params.toString();
  return rest && `?${rest}`;
}
