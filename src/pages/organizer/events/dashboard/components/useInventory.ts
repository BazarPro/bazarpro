import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useAssignMissingSellerNumbers } from '../../../../../hooks/useAssignMissingSellerNumbers';
import { useEventAccess } from '../../../../../hooks/useEventAccess';
import { useNowPassing } from '../../../../../hooks/useNowPassing';
import { api } from '../../../../../lib/api/functions';
import { useQuery } from '../../../../../lib/api/react';
import type { Id, VendorWithCalculations } from '../../../../../lib/api/types';
import { earlyIntake } from '../../../../../lib/intakeTime';
import { useOfflineIntake } from '../../../../../lib/offlineActions';
import { useDisconnected } from '../../../../../lib/offlineMode';
import { useOfflinePreparation } from '../../../../../lib/offlinePrefetch';
import { usePendingChanges } from '../../../../../lib/pendingChanges';
import { sellerTimes } from '../../../../../shared/eventFeatures';
import type { ProductWithStatus } from './inventoryTypes';

/**
 * Items and sellers of a bazaar for the team, with what this device still has to send. The
 * items page and the page of one seller work with the same data.
 */
export function useInventory(eventId: Id<'events'>) {
  const { t } = useTranslation('organizer');
  const access = useEventAccess(eventId);
  const { canManage } = access;
  const disconnected = useDisconnected();
  const intake = useOfflineIntake(eventId, ({ done, refused }) => {
    if (refused > 0) toast.warning(t('products.offline.refused', { count: refused }));
    else toast.success(t('products.offline.replayed', { count: done }));
  });
  const changes = usePendingChanges(eventId);
  const inventory = useQuery(
    api.eventProducts.getProductsForEventManagement,
    canManage ? { eventId } : 'skip'
  ) as ProductWithStatus[] | undefined;

  const products = useMemo(() => {
    if (!changes.count) return inventory;
    return inventory?.map((product) => {
      const item = changes.sold.get(product.eventProductId);
      if (item) {
        return {
          ...product,
          status: 'sold',
          sold: true,
          pendingPaid: item.paid,
          pendingChange: true,
        };
      }
      if (changes.changed.has(product.eventProductId) || changes.accepted.has(product._id)) {
        return { ...product, pendingChange: true };
      }
      return product;
    });
  }, [inventory, changes]);

  const vendors = useQuery(api.eventRoles.getVendorsForEvent, canManage ? { eventId } : 'skip') as
    | VendorWithCalculations[]
    | undefined;
  const vendorById = useMemo(() => new Map(vendors?.map((v) => [v._id, v])), [vendors]);
  const event = useQuery(api.events.getEvent, { id: eventId });
  // The intake works offline from what is on the device
  useOfflinePreparation(eventId, event, canManage);
  useAssignMissingSellerNumbers(eventId, vendors, canManage);

  const { dropoffEnd, pickupEnd } = sellerTimes(event ?? {});
  const now = useNowPassing([event?.startDate, event?.endDate, dropoffEnd, pickupEnd]);

  return {
    eventId,
    access,
    disconnected,
    intake,
    changes,
    products,
    vendors,
    vendorById,
    event,
    dropoffEnd,
    now,
    /** Asked before items are taken in days before the drop-off (#490) */
    early: earlyIntake(event, now),
  };
}

export type Inventory = ReturnType<typeof useInventory>;
