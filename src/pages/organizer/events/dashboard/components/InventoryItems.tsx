import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { UnifiedReturnDialog } from '../../../../../components/products/UnifiedReturnDialog';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { WalkInProductDialog } from '../../../../../components/walkIn/WalkInProductDialog';
import { useFeatureFlags } from '../../../../../hooks/useFeatureFlags';
import {
  useInventoryActions,
  WORKS_OFFLINE,
  type InventoryActionType,
} from '../../../../../hooks/useInventoryActions';
import { api } from '../../../../../lib/api/functions';
import { useMutation, useQuery } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import { addToCachedCart } from '../../../../../lib/checkout';
import { PrintDialog, type Print } from '../../../../../components/print/PrintDialog';
import { awaitsDonation } from '../../../../../lib/donations';
import { getUserFacingErrorMessage } from '../../../../../lib/errors';
import { sellerPath } from '../../../../../lib/sellerPath';
import { needsIdCheck } from '../../../../../lib/walkInDetails';
import { resolveEventFeatures } from '../../../../../shared/eventFeatures';
import { InventoryConfirmDialog } from './InventoryConfirmDialog';
import type { ProductWithStatus } from './inventoryTypes';
import { ProductManagementList, type ProductManagementTab } from './ProductManagementList';
import type { Inventory } from './useInventory';

/** The list of items with everything to be done to a single one: all items, or one seller's. */
export function InventoryItems({
  inventory,
  items,
  showSeller = true,
  tab,
  onTabChange,
  filterKey,
  autoReturnedOnly,
  onAutoReturnedOnlyChange,
}: {
  inventory: Inventory;
  /** Those of `inventory.products` to show */
  items: ProductWithStatus[];
  /** On the seller's own page the name would stand in every row */
  showSeller?: boolean;
  tab: ProductManagementTab;
  onTabChange: (tab: ProductManagementTab) => void;
  /** Changes with the search, so the list starts on page 1 again */
  filterKey: string;
  /** The tab "returned" shows only what the cron returned after the bazaar (#305) */
  autoReturnedOnly: boolean;
  onAutoReturnedOnlyChange: (only: boolean) => void;
}) {
  const { t } = useTranslation('organizer');
  const navigate = useNavigate();
  const location = useLocation();
  const { eventId, disconnected, intake, products: all, vendorById, event, early, now } = inventory;
  const { can, canManage } = inventory.access;
  const { isUndoInventoryActionsEnabled } = useFeatureFlags();
  const { performAction, isSubmitting } = useInventoryActions(intake);
  const locationCategories = useQuery(
    api.eventLocationCategories.listForEvent,
    canManage ? { eventId } : 'skip'
  );
  const [printing, setPrinting] = useState<Print | null>(null);
  const [editingWalkIn, setEditingWalkIn] = useState<ProductWithStatus | null>(null);
  const [deletingWalkIn, setDeletingWalkIn] = useState<ProductWithStatus | null>(null);
  const deleteWalkInProduct = useMutation(api.walkInSellers.deleteWalkInProduct);
  const undoRejection = useMutation(api.eventProducts.undoRejection);
  const setReleased = useMutation(api.donations.setReleased);
  const setMissing = useMutation(api.eventProducts.setMissing);

  // "17 · Erika Muster": the number helps to sort items back to their seller
  const vendorName = (id: Id<'users'>) => {
    const vendor = vendorById.get(id);
    const name = vendor?.name ?? '-';
    return vendor?.sellerNumber ? `${vendor.sellerNumber} · ${name}` : name;
  };

  // Individual product action states
  const [returnDialogOpen, setReturnDialogOpen] = useState(false);
  const [confirmDialogOpen, setConfirmDialogOpen] = useState(false);
  const [activeAction, setActiveAction] = useState<{
    type: InventoryActionType;
    eventProductId: Id<'eventProducts'>;
    productTitle: string;
    price: number;
    discountPercent?: number;
    vendorId?: Id<'users'>;
  } | null>(null);

  const activeProduct = useMemo(
    () => all?.find((p) => p.eventProductId === activeAction?.eventProductId),
    [all, activeAction]
  );

  const triggerConfirm = (
    type: InventoryActionType,
    eventProductId: Id<'eventProducts'>,
    productTitle: string,
    price: number,
    discountPercent?: number
  ) => {
    const product = all?.find((p) => p.eventProductId === eventProductId);
    setActiveAction({
      type,
      eventProductId,
      productTitle,
      price,
      discountPercent,
      vendorId: product?.vendorId,
    });

    if (type === 'return') setReturnDialogOpen(true);
    else setConfirmDialogOpen(true);
  };

  const handleExecuteAction = async (opts?: {
    locationCategoryId?: Id<'eventLocationCategories'>;
    internalNote?: string;
  }) => {
    if (!activeAction) return;
    const { success, queued } = await performAction(activeAction.type, {
      eventProductId: activeAction.eventProductId,
      eventId,
      productId: activeProduct?._id,
      label: activeAction.productTitle,
      ...(activeAction.type === 'markAvailable' && opts?.locationCategoryId !== undefined
        ? { locationCategoryId: opts.locationCategoryId }
        : {}),
    });
    if (queued) toast.success(t('products.offline.saved'));
    const previousNote = activeProduct?.internalNote ?? '';
    if (success && opts?.internalNote !== undefined && opts.internalNote.trim() !== previousNote) {
      try {
        await intake.run(
          {
            name: 'eventProducts.setEventProductNote',
            args: { eventProductId: activeAction.eventProductId, note: opts.internalNote },
          },
          activeAction.productTitle
        );
      } catch (error) {
        toast.error(t('products.noteFailed'), {
          description: getUserFacingErrorMessage(error),
        });
      }
    }
    if (success) setConfirmDialogOpen(false);
  };

  const handleConfirmReturn = async () => {
    if (!activeAction) return false;
    const { success, queued } = await performAction('return', {
      eventProductId: activeAction.eventProductId,
      label: activeAction.productTitle,
    });
    if (queued) toast.success(t('products.offline.saved'));
    return success;
  };

  const handleUndoRejection = async (product: ProductWithStatus) => {
    try {
      await undoRejection({ eventProductId: product.eventProductId });
      toast.success(t('products.rejectionUndone', { title: product.title }));
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    }
  };

  const handleSetMissing = async (product: ProductWithStatus, missing: boolean) => {
    try {
      await setMissing({ eventProductId: product.eventProductId, missing });
      if (missing) toast.success(t('missing.marked', { title: product.title }));
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    }
  };

  const handleReleaseDonation = async (product: ProductWithStatus) => {
    try {
      await setReleased({
        eventId,
        productIds: [product._id],
        released: !product.donationReleased,
      });
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    }
  };

  return (
    <>
      <ProductManagementList
        products={items}
        showSeller={showSeller}
        resolveVendorName={vendorName}
        isWalkInVendor={(id) => !!vendorById.get(id)?.managedByEventId}
        isVendorPaid={(id) => !!vendorById.get(id)?.paid}
        stillPicksUp={(id) => !!vendorById.get(id)?.paidByTransfer}
        over={!!event && event.endDate < now}
        isSubmitting={isSubmitting}
        intakeBlocked={intake.blocked}
        disconnected={disconnected}
        onSetMissing={(product, missing) => void handleSetMissing(product, missing)}
        donationPurpose={event ? resolveEventFeatures(event).donationPurpose : undefined}
        onPrintDonations={(items) =>
          event &&
          setPrinting({
            title: t('donationList.title', { ns: 'leftovers' }),
            load: async () => {
              const { donationListFile } = await import('../../../../../lib/donationListPdf');
              return donationListFile(event, items);
            },
          })
        }
        isUndoInventoryActionsEnabled={isUndoInventoryActionsEnabled}
        can={can}
        activeTab={tab}
        onTabChange={onTabChange}
        onTriggerConfirm={triggerConfirm}
        onAddToCheckout={(product) => {
          addToCachedCart(eventId, product._id);
          navigate(`/events/view/${eventId}/checkout`, {
            state: { fromProducts: location.pathname + location.search },
          });
        }}
        onNavigateToProduct={(id) => navigate(`/products/view/${id}`, { state: { eventId } })}
        onShowReceipt={(id) => navigate(`/events/view/${eventId}/receipts?item=${id}`)}
        onSelectVendor={(id) => navigate(sellerPath(eventId, id))}
        onEditWalkInProduct={setEditingWalkIn}
        onDeleteWalkInProduct={setDeletingWalkIn}
        onUndoRejection={(product) => void handleUndoRejection(product)}
        awaitsDonation={(product) => !disconnected && awaitsDonation(product, event?.endDate, now)}
        onReleaseDonation={
          event && resolveEventFeatures(event).donations && !disconnected
            ? (product) => void handleReleaseDonation(product)
            : undefined
        }
        filterKey={filterKey}
        autoReturnedOnly={autoReturnedOnly}
        onAutoReturnedOnlyChange={onAutoReturnedOnlyChange}
      />

      <PrintDialog print={printing} onClose={() => setPrinting(null)} />

      {editingWalkIn && (
        <WalkInProductDialog
          eventId={eventId}
          sellerId={editingWalkIn.vendorId}
          sellerName={vendorById.get(editingWalkIn.vendorId)?.name ?? t('walkIn.seller')}
          product={editingWalkIn}
          open
          onOpenChange={(open) => !open && setEditingWalkIn(null)}
        />
      )}

      <ConfirmDialog
        open={!!deletingWalkIn}
        onOpenChange={(open) => !open && setDeletingWalkIn(null)}
        title={t('walkIn.deleteTitle', { title: deletingWalkIn?.title })}
        description={t('walkIn.deleteText')}
        confirmLabel={t('list.delete')}
        onConfirm={async () => {
          if (!deletingWalkIn) return;
          try {
            await deleteWalkInProduct({ eventId, productId: deletingWalkIn._id });
            toast.success(t('walkIn.deleted', { title: deletingWalkIn.title }));
          } catch (error) {
            toast.error(getUserFacingErrorMessage(error));
          } finally {
            setDeletingWalkIn(null);
          }
        }}
        destructive
      />

      <InventoryConfirmDialog
        open={confirmDialogOpen}
        onOpenChange={setConfirmDialogOpen}
        type={activeAction?.type || null}
        productTitle={activeAction?.productTitle}
        saleAmount={activeProduct?.sale?.totalAmount}
        priceOffers={!!event && resolveEventFeatures(event).priceOffers}
        locationCategories={locationCategories}
        initialNote={activeProduct?.internalNote}
        idCheck={
          activeProduct && needsIdCheck(vendorById.get(activeProduct.vendorId))
            ? {
                eventId,
                seller: vendorById.get(activeProduct.vendorId)!,
                withContact: can('sellerData'),
              }
            : undefined
        }
        feeGroupCheck={
          activeProduct && vendorById.get(activeProduct.vendorId)?.feeGroup?.pending
            ? {
                eventId,
                seller: vendorById.get(activeProduct.vendorId)!,
                groups: event?.features?.feeGroups ?? [],
              }
            : undefined
        }
        early={early}
        blocked={
          disconnected &&
          !(activeAction && WORKS_OFFLINE.includes(activeAction.type) && !intake.blocked)
        }
        onConfirm={handleExecuteAction}
        isSubmitting={isSubmitting}
      />

      {activeAction && (
        <UnifiedReturnDialog
          open={returnDialogOpen}
          onOpenChange={setReturnDialogOpen}
          productTitle={activeAction.productTitle}
          vendorName={activeAction.vendorId && vendorName(activeAction.vendorId)}
          onConfirmReturn={handleConfirmReturn}
          onMissing={
            activeProduct && !activeProduct.missing && !disconnected
              ? async () => {
                  await handleSetMissing(activeProduct, true);
                  setReturnDialogOpen(false);
                }
              : undefined
          }
          blocked={intake.blocked}
          isSubmitting={isSubmitting}
        />
      )}
    </>
  );
}
