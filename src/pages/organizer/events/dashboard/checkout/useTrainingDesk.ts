import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Id } from '../../../../../lib/api/types';
import { productIdFromCode } from '../../../../../lib/checkout';
import { TRAINING_ITEMS, trainingItemOf } from '../../../../../lib/trainingLabels';
import { resolveEventFeatures } from '../../../../../shared/eventFeatures';
import type { Desk, DeskItem, SoldCart } from './desk';

const nothing = () => {};

/** Always online and never with a copy or a queue, so the desk has nothing to store or send */
const OFFLINE: Desk['offline'] = {
  available: false,
  disconnected: false,
  offline: false,
  proofHistory: undefined,
  snapshot: null,
  pending: 0,
  refusedWith: undefined,
  retry: nothing,
  refreshFailed: false,
  refreshing: false,
  refresh: () => Promise.resolve(),
};

const STORED: Desk['stored'] = { cart: [], given: '' };

/**
 * The source of a training run (#442): two items and nothing else. It has no way to the
 * backend, the storage of the device, SumUp or the offline queue; what it "sells" goes to
 * `onSold` and is gone. Keep it that way: no api and no lib/offlineCheckout calls in here.
 */
export function useTrainingDesk({
  eventId,
  event,
  onStep,
  onSold,
}: {
  eventId: string;
  /** Only to take the money as the bazaar does: the price, or the commission at a direct sale */
  event: Desk['event'];
  onStep: NonNullable<Desk['onStep']>;
  onSold: (sold: SoldCart) => void;
}): Desk {
  const { t } = useTranslation('organizer');

  const read = useCallback<Desk['read']>(
    (code) => {
      const item = trainingItemOf(code);
      if (item) return { productId: item.id };
      return {
        refused: t(productIdFromCode(code) ? 'training.realLabel' : 'checkout.notALabel'),
      };
    },
    [t]
  );

  const items = useMemo(
    () =>
      new Map<string, DeskItem>(
        TRAINING_ITEMS.map(({ id, title, size, price }) => [
          id,
          {
            item: {
              eventProductId: id as string as Id<'eventProducts'>,
              productId: id,
              title: t(`training.item.${title}`),
              image: null as unknown as Id<'_storage'>,
              status: 'available',
              price,
              listPrice: price,
              discountPercent: undefined,
              minimumPrice: undefined,
              sellerPaidOut: false,
              attributes: size
                ? [{ label: 'Größe', labelEn: 'Size', value: size, text: `Größe: ${size}` }]
                : [],
              sellerId: 'training' as Id<'users'>,
            },
            offers: [],
          },
        ])
      ),
    [t]
  );
  const useItem = useCallback(
    (productId: Id<'products'>): DeskItem => items.get(productId) ?? { item: null, offers: [] },
    [items]
  );

  return {
    eventId,
    training: true,
    event: event && {
      title: event.title,
      commission: event.commission,
      features: { directSale: resolveEventFeatures(event).directSale },
    },
    read,
    useItem,
    reservations: null,
    offline: OFFLINE,
    connected: true,
    card: null,
    stored: STORED,
    storeCart: nothing,
    storeGiven: nothing,
    sell: (request, sold) => {
      onSold(sold);
      return Promise.resolve({
        purchaseIds: request.items.map(() => '' as Id<'purchase'>),
        total: sold.taken,
        taken: sold.taken,
      });
    },
    queue: () => Promise.reject(new Error('A training run queues no sales')),
    onStep,
  };
}
