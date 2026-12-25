/** How many more items a seller may choose for a bazaar, in total and per category (#426). */
import type { ItemPlaces } from './api/types';

type Categories = readonly { _id: string; parentCategory?: string }[] | undefined;

export interface ItemPlace {
  /** Missing: the limit of all items of the seller */
  categoryId?: string;
  limit: number;
  /** Still free; below 0 when there are too many */
  left: number;
}

/** Whether an item of the category takes a place of the limit: a main one counts its own below. */
const counts = (place: ItemPlace, categoryId: string, categories: Categories) =>
  !place.categoryId ||
  place.categoryId === categoryId ||
  categories?.find((category) => category._id === categoryId)?.parentCategory === place.categoryId;

/**
 * The limits with what is left of them after a choice: `added` and `removed` are the
 * categories of the items that come and go. The total limit first, then as the categories
 * are listed.
 */
export function placesAfter(
  places: ItemPlaces | null | undefined,
  categories: Categories,
  added: readonly string[] = [],
  removed: readonly string[] = []
): ItemPlace[] {
  if (!places) return [];
  const order = (id: string) => categories?.findIndex((category) => category._id === id) ?? 0;
  const limits: ItemPlace[] = [
    ...(places.limit === undefined
      ? []
      : [{ limit: places.limit, left: places.limit - places.taken }]),
    ...[...places.categories]
      .sort((a, b) => order(a.categoryId) - order(b.categoryId))
      .map(({ categoryId, limit, taken }) => ({ categoryId, limit, left: limit - taken })),
  ];
  const used = (place: ItemPlace, ids: readonly string[]) =>
    ids.filter((id) => counts(place, id, categories)).length;
  return limits.map((place) => ({
    ...place,
    left: place.left - used(place, added) + used(place, removed),
  }));
}

/** The first limit that leaves no room for an item of the category. */
export function fullPlace(
  places: readonly ItemPlace[],
  categoryId: string,
  categories: Categories
): ItemPlace | undefined {
  return places.find((place) => place.left <= 0 && counts(place, categoryId, categories));
}

/** The items that still fit, in their order, and the limit the first other one met. */
export function fitting<T extends { productCategory: string }>(
  items: readonly T[],
  places: readonly ItemPlace[],
  categories: Categories
): { fit: T[]; full?: ItemPlace } {
  let left = [...places];
  let full: ItemPlace | undefined;
  const fit = items.filter(({ productCategory }) => {
    const met = fullPlace(left, productCategory, categories);
    if (met) {
      full ??= met;
      return false;
    }
    left = left.map((place) =>
      counts(place, productCategory, categories) ? { ...place, left: place.left - 1 } : place
    );
    return true;
  });
  return { fit, full };
}
