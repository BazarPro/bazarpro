import { useMutation } from '../lib/api/react';
import { api } from '../lib/api/functions';
import type { Id } from '../lib/api/types';
import { useState } from 'react';
import { toast } from 'sonner';
import { getUserFacingErrorMessage } from '../lib/errors';
import type { useOfflineIntake } from '../lib/offlineActions';

export type InventoryActionType =
  | 'return'
  | 'undoSale'
  | 'undoReturn'
  | 'markAvailable'
  | 'undoAcceptance'
  | 'donate'
  | 'undoDonation';

/** What the app on the device keeps and sends later; the rest needs the backend (#492) */
export const WORKS_OFFLINE: readonly InventoryActionType[] = [
  'markAvailable',
  'undoAcceptance',
  'return',
];

/**
 * The team's actions on an item. With `intake` (useOfflineIntake) accepting, taking that
 * back and returning also work offline: they are queued and replayed once online.
 */
export function useInventoryActions(intake?: ReturnType<typeof useOfflineIntake>) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  const updateStatusMutation = useMutation(api.eventProducts.updateProductStatus);
  const undoSaleMutation = useMutation(api.purchases.undoSale);
  const undoReturnMutation = useMutation(api.eventProducts.undoReturn);
  const donateMutation = useMutation(api.donations.confirm);
  const undoDonationMutation = useMutation(api.donations.undo);
  const markAllAvailableMutation = useMutation(api.eventProducts.markAllVendorProductsAvailable);

  const performAction = async (
    type: InventoryActionType,
    args: {
      eventProductId?: Id<'eventProducts'>;
      eventId?: Id<'events'>;
      /** For a donation, which the backend takes for several items at once */
      productId?: Id<'products'>;
      vendorId?: Id<'users'>;
      locationCategoryId?: Id<'eventLocationCategories'>;
      /** The item title, for an action the backend refuses after offline */
      label?: string;
    },
    onSuccess?: () => void
  ) => {
    setIsSubmitting(true);
    let queued = false;
    try {
      switch (type) {
        case 'return':
        case 'undoAcceptance': {
          if (!args.eventProductId) throw new Error('Missing ID');
          const changed = {
            eventProductId: args.eventProductId,
            status: type === 'return' ? ('returned' as const) : ('announced' as const),
          };
          if (intake) {
            ({ queued } = await intake.run(
              { name: 'eventProducts.updateProductStatus', args: changed },
              args.label ?? ''
            ));
          } else {
            await updateStatusMutation(changed);
          }
          break;
        }
        case 'undoSale':
          if (!args.eventProductId) throw new Error('Missing ID');
          await undoSaleMutation({ eventProductId: args.eventProductId });
          break;
        case 'undoReturn':
          if (!args.eventProductId) throw new Error('Missing ID');
          await undoReturnMutation({ eventProductId: args.eventProductId });
          break;
        case 'donate':
          // Never queued: only the backend knows what the seller wants by now (#423)
          if (!args.eventId || !args.productId) throw new Error('Missing ID');
          await donateMutation({ eventId: args.eventId, productIds: [args.productId] });
          break;
        case 'undoDonation':
          if (!args.eventProductId) throw new Error('Missing ID');
          await undoDonationMutation({ eventProductId: args.eventProductId });
          break;
        case 'markAvailable': {
          if (!args.eventProductId) throw new Error('Missing ID');
          const accepted = {
            eventProductId: args.eventProductId,
            status: 'available' as const,
            ...(args.locationCategoryId !== undefined
              ? { locationCategoryId: args.locationCategoryId }
              : {}),
          };
          if (intake) {
            ({ queued } = await intake.run(
              { name: 'eventProducts.updateProductStatus', args: accepted },
              args.label ?? ''
            ));
          } else {
            await updateStatusMutation(accepted);
          }
          break;
        }
      }
      onSuccess?.();
      return { success: true, queued };
    } catch (err) {
      console.error(`Inventory action ${type} failed:`, err);
      toast.error('Aktion fehlgeschlagen', {
        description: getUserFacingErrorMessage(err),
      });
      return { success: false, error: err };
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleMarkAllAvailable = async (
    eventId: Id<'events'>,
    vendorId: Id<'users'>,
    onSuccess?: () => void
  ) => {
    setIsSubmitting(true);
    try {
      if (intake) {
        await intake.run(
          { name: 'eventProducts.markAllVendorProductsAvailable', args: { eventId, vendorId } },
          ''
        );
      } else {
        await markAllAvailableMutation({ eventId, vendorId });
      }
      onSuccess?.();
    } catch (err) {
      toast.error('Warenannahme fehlgeschlagen', {
        description: getUserFacingErrorMessage(err),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    performAction,
    handleMarkAllAvailable,
    isSubmitting,
  };
}
