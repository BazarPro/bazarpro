/** Unsold items of an earlier bazaar for the next one (#377): what can come along, and why not. */
import { getCategoryFields } from '../shared/categoryFields';
import { isCategoryAllowed } from '../shared/categoryTree';
import {
  missingForEvent,
  resolveEventFeatures,
  type StoredEventFeatures,
} from '../shared/eventFeatures';
import type { CompletionProduct } from './productCompletion';

export type TakeAlongState = 'ready' | 'there' | 'sold' | 'donated' | 'category' | 'incomplete';

type Product = CompletionProduct & { sold: boolean; donated?: boolean };
type Target = {
  _id: string;
  title: string;
  categories?: string[];
  features?: StoredEventFeatures;
};
type Categories = NonNullable<Parameters<typeof getCategoryFields>[1]> &
  NonNullable<Parameters<typeof isCategoryAllowed>[2]>;

/** Whether an item can be announced at the bazaar; the server checks the same again. */
export function takeAlongState(
  product: Product,
  target: Target,
  categories: Categories | undefined
): TakeAlongState {
  if (product.sold) return 'sold';
  // Kept by a bazaar (#423): gone like a sold one
  if (product.donated) return 'donated';
  if (product.eventIds?.includes(target._id)) return 'there';
  if (!isCategoryAllowed(product.productCategory, target.categories, categories)) return 'category';
  const fields = getCategoryFields(product.productCategory, categories);
  return missingForEvent(product, target, fields).length > 0 ? 'incomplete' : 'ready';
}

type Labelled = { features?: StoredEventFeatures };
const isNumbered = (event: Labelled) => resolveEventFeatures(event).labelMark === 'sellerNumber';

/** Whether the labels of one bazaar still fit the next: a seller number belongs to one only. */
export const oldLabelsFit = (from: Labelled, to: Labelled) => !isNumbered(from) && !isNumbered(to);

/** What is left from a longer time ago is hardly waiting for the next bazaar any more */
const LEFT_FOR_MS = 400 * 24 * 3600 * 1000;

/**
 * The latest past bazaar with items left over that the next one takes and that are not there
 * yet, with those items; undefined when nothing is left.
 */
export function leftFromLast<P extends Product, E extends { _id: string; endDate: number }>(
  products: P[],
  events: E[],
  target: Target,
  categories: Categories | undefined,
  now: number
): { event: E; products: P[] } | undefined {
  const past = events
    .filter((event) => event.endDate < now && event.endDate > now - LEFT_FOR_MS)
    .sort((a, b) => b.endDate - a.endDate);
  for (const event of past) {
    const left = products.filter(
      (product) =>
        product.eventIds?.includes(event._id) &&
        ['ready', 'incomplete'].includes(takeAlongState(product, target, categories))
    );
    if (left.length > 0) return { event, products: left };
  }
  return undefined;
}
