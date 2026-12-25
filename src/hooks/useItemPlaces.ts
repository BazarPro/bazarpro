import { useTranslation } from 'react-i18next';
import { categoryName } from '../i18n/categories';
import { api } from '../lib/api/functions';
import { useQuery } from '../lib/api/react';
import type { Id } from '../lib/api/types';
import { placesAfter, type ItemPlace } from '../lib/itemPlaces';

/**
 * The seller's own limits at a bazaar (#426) after a choice, with their texts. `added` and
 * `removed`: categories of the items the choice adds to the bazaar and takes off it.
 */
export function useItemPlaces(
  eventId: string | null | undefined,
  added?: readonly string[],
  removed?: readonly string[]
) {
  const { t } = useTranslation('seller');
  const stored = useQuery(
    api.sellerNumbers.getMyItemPlaces,
    eventId ? { eventId: eventId as Id<'events'> } : 'skip'
  );
  const categories = useQuery(api.categories.getAllCategories);
  const nameOf = (place: ItemPlace) => {
    const category = categories?.find(({ _id }) => _id === place.categoryId);
    return category ? categoryName(category) : '';
  };
  const text = (place: ItemPlace) => {
    const values = { category: nameOf(place), limit: place.limit, count: Math.abs(place.left) };
    if (place.left < 0) {
      return place.categoryId ? t('itemPlaces.categoryOver', values) : t('itemPlaces.over', values);
    }
    return place.categoryId ? t('itemPlaces.category', values) : t('itemPlaces.total', values);
  };
  /** Why an item does not fit any more */
  const fullText = (place: ItemPlace) =>
    place.categoryId
      ? t('itemPlaces.categoryFull', { category: nameOf(place), limit: place.limit })
      : t('itemPlaces.full', { limit: place.limit });
  const places = placesAfter(stored, categories, added, removed);
  return { places, texts: places.map(text), text, fullText };
}
