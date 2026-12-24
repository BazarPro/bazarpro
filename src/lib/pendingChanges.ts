import { useMemo } from 'react';
import { useActionState } from './offlineActions';
import { queuedTakings, useSaleState, type OfflineSale } from './offlineCheckout';
import { isOfflineAvailable } from './offlineMode';

export const PENDING_HASH = '#pending-changes';
export const pendingChangesPath = (eventId: string) =>
  `/events/view/${eventId}/products${PENDING_HASH}`;

/** Derive the inventory from the durable queues, including after an offline restart. */
export function usePendingChanges(eventId?: string) {
  const id = isOfflineAvailable() ? eventId : undefined;
  const { state: saleState, refusedWith } = useSaleState(id);
  const sales = saleState.queue;
  const { state: actions } = useActionState(id);
  return useMemo(() => {
    const sold = new Map<string, OfflineSale['items'][number]>();
    const changed = new Set<string>();
    const accepted = new Set<string>();
    for (const sale of sales) {
      for (const item of sale.items) sold.set(item.eventProductId, item);
    }
    for (const action of actions) {
      if (action.name === 'eventProducts.markAllVendorProductsAvailable') {
        for (const id of action.args.seenProductIds ?? []) accepted.add(id);
      } else changed.add(action.args.eventProductId);
    }
    return {
      sales,
      /** What this device took for them, by way of payment */
      takings: queuedTakings(saleState),
      actions,
      sold,
      changed,
      accepted,
      refusedWith,
      count: sales.length + actions.length,
    };
  }, [actions, sales, saleState, refusedWith]);
}
