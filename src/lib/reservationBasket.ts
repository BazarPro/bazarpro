import { useSyncExternalStore } from 'react';
import type { Id } from './api/types';

/**
 * The items a visitor chose to reserve at a bazaar (#430). Kept in the browser, so they are
 * still there after a look at another item; the bazaar holds nothing before the form is sent.
 */

/** As `MAX_ITEMS` in backend/src/modules/reservations.rs */
export const MAX_RESERVED_ITEMS = 20;
/** As `KEPT_DAYS` there */
export const RESERVATIONS_KEPT_DAYS = 14;

const NONE: Id<'products'>[] = [];
const baskets = new Map<string, Id<'products'>[]>();
const listeners = new Set<() => void>();

const storageKey = (eventId: string) => `bazarpro.reservation.${eventId}`;

function read(eventId: string): Id<'products'>[] {
  const known = baskets.get(eventId);
  if (known) return known;
  let stored = NONE;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(eventId)) ?? '[]');
    if (Array.isArray(parsed)) {
      stored = parsed.filter((id): id is Id<'products'> => typeof id === 'string');
    }
  } catch {
    // Blocked or broken storage: an empty basket
  }
  baskets.set(eventId, stored);
  return stored;
}

export function setBasket(eventId: string, products: Id<'products'>[]) {
  baskets.set(eventId, products);
  try {
    if (products.length > 0) localStorage.setItem(storageKey(eventId), JSON.stringify(products));
    else localStorage.removeItem(storageKey(eventId));
  } catch {
    // Private mode: the basket lasts for this visit
  }
  for (const listener of listeners) listener();
}

export function toggleInBasket(eventId: string, product: Id<'products'>) {
  const basket = read(eventId);
  setBasket(
    eventId,
    basket.includes(product) ? basket.filter((id) => id !== product) : [...basket, product]
  );
}

function subscribe(listener: () => void) {
  // Another tab changed it
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith(storageKey('')))
      baskets.delete(event.key.slice(storageKey('').length));
    listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useReservationBasket(eventId: string): Id<'products'>[] {
  return useSyncExternalStore(subscribe, () => read(eventId));
}
