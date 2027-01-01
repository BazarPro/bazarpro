import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../../../../lib/api/functions';
import { useConnected, useIsFromDevice, useMutation, useQuery } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import { useCashRegister } from '../../../../../lib/cashRegister';
import {
  clearCachedCart,
  loadCachedCart,
  productIdFromCode,
  saveCachedCart,
  type CartEntry,
} from '../../../../../lib/checkout';
import {
  enqueueSale,
  lookupOffline,
  reservationsInCopy,
  useOfflineCheckout,
} from '../../../../../lib/offlineCheckout';
import { useOfflinePreparation } from '../../../../../lib/offlinePrefetch';
import { useSumUpSolo } from '../../../../../lib/sumupSolo';
import { trainingItemOf } from '../../../../../lib/trainingLabels';
import { useSumUp } from '../../../../../native/sumup';
import { resolveEventFeatures } from '../../../../../shared/eventFeatures';
import type { Desk } from './desk';

const givenKey = (eventId: string) => `bazarpro.checkout.given.${eventId}`;
function loadGiven(eventId: string): string {
  try {
    return sessionStorage.getItem(givenKey(eventId)) || '';
  } catch {
    return '';
  }
}
function saveGiven(eventId: string, given: string) {
  try {
    if (given) sessionStorage.setItem(givenKey(eventId), given);
    else sessionStorage.removeItem(givenKey(eventId));
  } catch {
    // Private mode: the field is just empty after a reload
  }
}

/**
 * The cash desk of a bazaar. Each item is a live query, so a sale at another desk or a
 * changed discount shows up right away. Without internet the app sells from its copy of
 * the items and books the sales later (lib/offlineCheckout.ts). Belongs to one bazaar:
 * another one needs a new instance (`key`).
 */
export function useLiveDesk(eventId: Id<'events'>): Desk {
  const { t } = useTranslation('organizer');
  const sell = useMutation(api.purchases.sellProducts);
  const connected = useConnected();
  const { registerId, several } = useCashRegister(eventId);
  // Product pages and seller IDs too, for a look at an item without internet
  const event = useQuery(api.events.getEvent, { id: eventId });
  useOfflinePreparation(eventId, event, true);
  const offline = useOfflineCheckout(eventId, ({ booked, conflicts }) => {
    if (conflicts > 0) {
      toast.warning(t('offlineChanges.conflicts', { ns: 'common', count: conflicts }));
    } else {
      toast.success(t('offlineChanges.synced', { ns: 'common', count: booked }));
    }
  });
  const cardPayments = !!event && resolveEventFeatures(event).cardPayments;
  const sumUp = useSumUp(cardPayments, eventId);
  const solo = useSumUpSolo(cardPayments && !sumUp.available, eventId);

  const [stored] = useState(() => ({ cart: loadCachedCart(eventId), given: loadGiven(eventId) }));
  const storeCart = useCallback(
    (cart: CartEntry[]) => {
      if (cart.length > 0) saveCachedCart(eventId, cart);
      else clearCachedCart(eventId);
    },
    [eventId]
  );
  const storeGiven = useCallback((given: string) => saveGiven(eventId, given), [eventId]);

  const read = useCallback<Desk['read']>(
    (code) => {
      if (trainingItemOf(code)) return { refused: t('training.labelAtDesk') };
      const productId = productIdFromCode(code);
      return productId
        ? { productId: productId as Id<'products'> }
        : { refused: t('checkout.notALabel') };
    },
    [t]
  );

  const { offline: isOffline, disconnected, available, snapshot } = offline;
  const useItem = useMemo(() => {
    const blocked = disconnected && !available;
    return function useLiveItem(productId: Id<'products'>): ReturnType<Desk['useItem']> {
      const args = isOffline ? ('skip' as const) : { eventId, productId };
      const item = useQuery(api.purchases.getCheckoutItem, args);
      // Kept from an earlier visit: it may be sold meanwhile, so it still counts as unchecked
      const old = useIsFromDevice(api.purchases.getCheckoutItem, args);
      const offerArgs =
        !isOffline && item ? { eventProductId: item.eventProductId } : ('skip' as const);
      const offers = useQuery(api.offers.getAcceptedOffersForEventProduct, offerArgs);
      const oldOffers = useIsFromDevice(api.offers.getAcceptedOffersForEventProduct, offerArgs);
      if (isOffline) {
        const copy = lookupOffline(snapshot, productId);
        return { item: copy, offers: copy?.offers, noCopy: !snapshot };
      }
      return {
        item: old ? undefined : item,
        offers: oldOffers ? undefined : offers,
        waits: blocked,
      };
    };
  }, [eventId, isOffline, disconnected, available, snapshot]);

  // Also while the switch is off: what was confirmed before is still picked up
  const live = useQuery(api.reservations.getForDesk, isOffline ? 'skip' : { eventId });
  const reservations = useMemo(
    () => (isOffline ? reservationsInCopy(snapshot, Date.now()) : (live ?? [])),
    [isOffline, snapshot, live]
  );
  const takesReservations = !!event && resolveEventFeatures(event).reservations;

  return {
    eventId,
    training: false,
    registerMissing: several && !registerId,
    event,
    read,
    useItem,
    reservations: takesReservations || reservations.length > 0 ? reservations : null,
    offline,
    connected,
    card: cardPayments ? { sumUp, solo } : null,
    stored,
    storeCart,
    storeGiven,
    sell: (request) => sell({ ...request, ...(registerId && { registerId }) }),
    queue: (sale, feeCapSpent, taken) =>
      enqueueSale(eventId, { ...sale, ...(registerId && { registerId }) }, feeCapSpent, taken),
  };
}
