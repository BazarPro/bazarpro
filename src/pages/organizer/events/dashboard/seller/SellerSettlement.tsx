import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { SellerPayoutChoice } from '../../../../../components/payouts/SellerPayoutChoice';
import type { ItemCounts } from '../../../../../components/sellers/details/sellerSteps';
import { RegisterSelect } from '../../../../../components/registers/RegisterSelect';
import { Notice } from '../../../../../components/ui/notice';
import { useChange } from '../../../../../hooks/useChange';
import { api } from '../../../../../lib/api/functions';
import { useMutation, useOptionalQuery } from '../../../../../lib/api/react';
import type { Id, VendorWithCalculations } from '../../../../../lib/api/types';
import { useCashRegister } from '../../../../../lib/cashRegister';
import { resolveEventFeatures } from '../../../../../shared/eventFeatures';
import type { ProductWithStatus } from '../components/inventoryTypes';
import type { Inventory } from '../components/useInventory';
import { VendorSettlement } from '../components/VendorSettlement';
import { useReturnToSeller } from './useReturnToSeller';

/** The money of one seller and what goes back to them */
export function SellerSettlement({
  inventory,
  vendor,
  items,
  counts,
  unsold,
  next,
}: {
  inventory: Inventory;
  vendor: VendorWithCalculations;
  items: ProductWithStatus[];
  counts: ItemCounts;
  /** Still at the bazaar, also what only the nightly cron marked as returned */
  unsold: ProductWithStatus[];
  /** Once it is done: on to the next seller */
  next?: ReactNode;
}) {
  const { t } = useTranslation('organizer');
  const { eventId, event, now, disconnected } = inventory;
  const { can } = inventory.access;
  const settleVendor = useMutation(api.eventSeller.settleVendor);
  const unsettle = useMutation(api.eventSeller.unmarkVendorPayoutReceived);
  const { giveBack, busy: returning } = useReturnToSeller(eventId, vendor._id);
  const { run, busy } = useChange();
  const choice = useOptionalQuery(
    api.payouts.getForSeller,
    event && resolveEventFeatures(event).bankTransfer ? { eventId, sellerId: vendor._id } : 'skip'
  );
  const seller = { eventId, vendorUserId: vendor._id };
  const setMissing = useMutation(api.eventProducts.setMissing);
  const { registerId, several } = useCashRegister(eventId, { use: 'payout' });
  const takesDonations = !!event && resolveEventFeatures(event).donations;
  const listing = (id: string) => items.find((item) => item._id === id)?.eventProductId;

  return (
    <div className="space-y-4">
      {/* Nothing handed in, nothing to pay out: nothing to ask either */}
      {choice && !vendor.paid && (choice.method || vendor.settlement !== 'nothingHandedIn') && (
        <SellerPayoutChoice
          eventId={eventId}
          sellerId={vendor._id}
          name={vendor.name ?? t('settle.seller')}
          choice={choice}
          pending={vendor.pendingTransfer}
        />
      )}
      {!vendor.paid && (vendor.prepaidFeeDue ?? 0) > 0.005 && (
        <Notice>{t('prepaid.stillOpen')}</Notice>
      )}
      <VendorSettlement
        vendor={vendor}
        // The seller's fee group may have its own commission (#302); paid out: as settled
        commissionPercent={vendor.commissionPercent}
        itemsToReturn={unsold}
        soldCount={counts.sold}
        returnedCount={counts.returned}
        donatedCount={counts.donated}
        notHandedInCount={counts.announced}
        isSubmitting={busy || returning}
        disconnected={disconnected}
        soldItems={items
          .filter((item) => item.status === 'sold')
          .map((item) => ({
            _id: item._id,
            title: item.title,
            price: item.pendingPaid ?? item.sale?.totalAmount ?? item.price,
          }))}
        takesDonations={takesDonations}
        register={<RegisterSelect eventId={eventId} collecting={vendor.payout < -0.005} />}
        registerMissing={several && !registerId}
        next={next}
        onSettle={async ({ donated, left, missing, found }) => {
          await run(async () => {
            for (const [ids, gone] of [
              [missing, true],
              [found, false],
            ] as const) {
              for (const id of ids) {
                const eventProductId = listing(id);
                if (eventProductId) await setMissing({ eventProductId, missing: gone });
              }
            }
            await settleVendor({
              ...seller,
              ...(donated.length > 0 && { donatedProductIds: donated as Id<'products'>[] }),
              ...(left.length > 0 && { leftProductIds: left as Id<'products'>[] }),
              ...(registerId && { registerId }),
            });
          }, t('products.settled'));
        }}
        onTransferred={async () => {
          await run(() => settleVendor({ ...seller, keepItems: true }), t('products.settled'));
        }}
        onReturn={
          can('return')
            ? async (donatedIds) => {
                await giveBack(donatedIds);
              }
            : undefined
        }
        onUndo={async (restoreItems) => {
          await run(async () => {
            const { restored } = await unsettle({
              ...seller,
              ...(restoreItems ? { restoreItems } : {}),
            });
            toast.success(
              restored > 0
                ? t('products.unsettledRestored', { count: restored })
                : t('products.unsettled')
            );
          });
        }}
        runningUntil={
          event && event.startDate <= now && event.endDate > now ? event.endDate : undefined
        }
        restorableCount={
          can('return') ? items.filter((item) => item.returnedBySettlement).length : 0
        }
        transfersPath={`/events/view/${eventId}/transfers`}
      />
    </div>
  );
}
