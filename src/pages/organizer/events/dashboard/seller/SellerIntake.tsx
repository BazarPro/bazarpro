import { useState } from 'react';
import { CheckCircle2, ChevronDown, FileUp, HandHelping, Package, PackageX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useEarlyIntakeText } from '../../../../../components/scanner/EarlyIntakeDialog';
import { IntakeOfflineNotice } from '../../../../../components/scanner/IntakeOfflineNotice';
import type { ItemCounts } from '../../../../../components/sellers/details/sellerSteps';
import { FeeGroupCheck } from '../../../../../components/sellers/FeeGroupCheck';
import { PrepaidFee } from '../../../../../components/sellers/PrepaidFee';
import { SellerIdCheck } from '../../../../../components/sellers/SellerIdCheck';
import { Button } from '../../../../../components/ui/button';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../../components/ui/dropdown-menu';
import { Notice } from '../../../../../components/ui/notice';
import { WalkInImportDialog } from '../../../../../components/walkIn/WalkInImportDialog';
import { WalkInProductDialog } from '../../../../../components/walkIn/WalkInProductDialog';
import { useChange } from '../../../../../hooks/useChange';
import type { VendorWithCalculations } from '../../../../../lib/api/types';
import { lacksAddress, needsIdCheck } from '../../../../../lib/walkInDetails';
import type { ProductWithStatus } from '../components/inventoryTypes';
import { ItemsBack } from '../components/ItemsBack';
import { RejectNotHandedIn } from '../components/RejectNotHandedIn';
import type { Inventory } from '../components/useInventory';
import { useReturnToSeller } from './useReturnToSeller';

/** Titles named before accepting everything of a seller */
const MAX_LISTED_ITEMS = 8;

/** Taking in the items of the seller at the table */
export function SellerIntake({
  inventory,
  vendor,
  items,
  counts,
  toReturn,
  addItem,
  onAddItemChange,
}: {
  inventory: Inventory;
  vendor: VendorWithCalculations;
  items: ProductWithStatus[];
  counts: ItemCounts;
  /** After the bazaar: what the seller at the table gets back (#468) */
  toReturn: ProductWithStatus[];
  /** The form for an item of a seller without an account; open for one just created */
  addItem: boolean;
  onAddItemChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('organizer');
  const { eventId, event, now, intake, disconnected, early } = inventory;
  const { can } = inventory.access;
  const { run, busy } = useChange();
  const earlyText = useEarlyIntakeText();
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const { giveBack, busy: returning } = useReturnToSeller(eventId, vendor._id);
  const goingBack = toReturn.filter((item) => !item.donationReleased);
  const staying = toReturn.filter((item) => item.donationReleased);
  const missing = goingBack.filter((item) => item.missing).length;
  const [importOpen, setImportOpen] = useState(false);
  const announced = items.filter((item) => item.status === 'announced');
  const name = vendor.name ?? t('products.seller');
  const walkIn = vendor.managedByEventId === eventId;
  const running = !!event && event.endDate >= now;
  const canAdd = walkIn && !vendor.paid;

  const acceptAll = () =>
    run(async () => {
      const { queued } = await intake.run(
        {
          name: 'eventProducts.markAllVendorProductsAvailable',
          args: {
            eventId,
            vendorId: vendor._id,
            // Those the question named: what the seller announces meanwhile was not handed in
            seenProductIds: announced.map((item) => item._id),
          },
        },
        vendor.name ?? ''
      );
      toast.success(
        queued
          ? t('products.offline.saved')
          : t('products.allAcceptedCount', { count: announced.length })
      );
      setAcceptOpen(false);
    });

  const states = [
    [counts.announced, t('products.countOpen', { count: counts.announced })],
    [
      counts.toReturn + counts.toDonate,
      t('products.countAccepted', { count: counts.toReturn + counts.toDonate }),
    ],
    [counts.sold, t('products.countSold', { count: counts.sold })],
    [counts.returned, t('products.countReturned', { count: counts.returned })],
    [counts.donated, t('team.count', { ns: 'leftovers', count: counts.donated })],
    [counts.rejected, t('products.countRejected', { count: counts.rejected })],
  ] as const;

  return (
    <div className="space-y-4">
      {/* Fixed seller data: compare with the ID card before the first intake */}
      {needsIdCheck(vendor) && (
        <SellerIdCheck eventId={eventId} seller={vendor} withContact={can('sellerData')} />
      )}
      {/* A self-declared fee group: confirm or remove it before the intake */}
      <FeeGroupCheck eventId={eventId} seller={vendor} groups={event?.features?.feeGroups ?? []} />
      {(can('intake') || can('payout')) && <PrepaidFee eventId={eventId} vendor={vendor} />}
      {goingBack.length > 0 && can('return') && (
        <Notice
          icon={HandHelping}
          title={t('products.sellerLeftovers', { count: goingBack.length })}
          data-testid="seller-leftovers"
          action={
            <Button
              variant={counts.announced > 0 ? 'outline' : 'default'}
              disabled={disconnected}
              onClick={() => setReturnOpen(true)}
            >
              <HandHelping className="h-4 w-4" /> {t('products.returnAllOfSeller')}
            </Button>
          }
        >
          {missing > 0 && t('missing.count', { count: missing })}
        </Notice>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold">
            {items.length > 0
              ? t('products.itemCount', { count: items.length })
              : t('sellerDetails.noItems')}
          </p>
          {items.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {states
                .filter(([count]) => count > 0)
                .map(([, label]) => label)
                .join(' · ')}
            </p>
          )}
        </div>
        {can('intake') && (canAdd || (counts.announced > 0 && !vendor.paid)) && (
          <div className="flex flex-col gap-2 sm:flex-row">
            {canAdd && (
              // One item at a time or the whole list of a shop at once (#241)
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="h-11 gap-2">
                    <Package className="h-4 w-4" /> {t('products.addItems')}
                    <ChevronDown className="h-4 w-4 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="min-w-(--radix-dropdown-menu-trigger-width)"
                >
                  <DropdownMenuItem disabled={disconnected} onSelect={() => onAddItemChange(true)}>
                    <Package /> {t('products.addItem')}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={disconnected} onSelect={() => setImportOpen(true)}>
                    <FileUp /> {t('walkIn.import.button')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {running && counts.announced > 0 && !vendor.paid && (
              <Button
                variant="outline"
                className="h-11 gap-2 max-sm:order-last"
                disabled={busy || disconnected}
                onClick={() => setRejectOpen(true)}
              >
                <PackageX className="h-4 w-4" /> {t('products.rejectNotHandedIn')}
              </Button>
            )}
            {counts.announced > 0 && !vendor.paid && (
              <Button
                className="h-11 gap-2 px-6 text-base"
                disabled={
                  busy ||
                  // The fee group is checked first (FeeGroupCheck above)
                  !!vendor.feeGroup?.pending ||
                  // And the address of a seller without an account added
                  lacksAddress(vendor) ||
                  intake.blocked
                }
                onClick={() => setAcceptOpen(true)}
              >
                <CheckCircle2 className="h-5 w-5" />{' '}
                {t('products.acceptAllConfirm', { count: counts.announced })}
              </Button>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={acceptOpen}
        onOpenChange={(open) => !busy && setAcceptOpen(open)}
        title={t('products.acceptAllTitle', { count: announced.length, name })}
        description={t('products.acceptAllText')}
        confirmLabel={t('products.acceptAllConfirm', { count: announced.length })}
        loading={busy}
        disabled={announced.length === 0 || intake.blocked}
        onConfirm={(e) => {
          // Open while saving, so a double click does not ask twice
          e.preventDefault();
          void acceptAll();
        }}
      >
        {intake.blocked && <IntakeOfflineNotice />}
        {early && (
          <Notice variant="warning" title={t('early.titleMany')}>
            {earlyText(early)}
          </Notice>
        )}
        <ul className="space-y-1 text-sm text-muted-foreground">
          {announced.slice(0, MAX_LISTED_ITEMS).map((item) => (
            <li key={item._id} className="truncate">
              {item.title}
            </li>
          ))}
          {announced.length > MAX_LISTED_ITEMS && (
            <li>{t('settle.more', { count: announced.length - MAX_LISTED_ITEMS })}</li>
          )}
        </ul>
      </ConfirmDialog>
      <ConfirmDialog
        open={returnOpen}
        onOpenChange={(open) => !returning && setReturnOpen(open)}
        title={t('products.returnLeftoversTitle', { count: goingBack.length })}
        confirmLabel={t('products.returnLeftoversConfirm')}
        loading={returning}
        disabled={toReturn.length === 0}
        onConfirm={(e) => {
          e.preventDefault();
          void giveBack(staying.map((item) => item._id)).then(
            (done) => done && setReturnOpen(false)
          );
        }}
      >
        <div>
          <ItemsBack name={name} itemsToReturn={goingBack} donations={staying} />
          {missing > 0 && (
            <p className="mt-3 text-sm text-muted-foreground">
              {t('missing.stillMarked', { count: missing })}
            </p>
          )}
        </div>
      </ConfirmDialog>
      <RejectNotHandedIn
        eventId={eventId}
        sellerId={vendor._id}
        items={announced}
        open={rejectOpen}
        onOpenChange={setRejectOpen}
      />
      {walkIn && (
        <>
          <WalkInProductDialog
            eventId={eventId}
            sellerId={vendor._id}
            sellerName={name}
            seller={vendor}
            withContact={can('sellerData')}
            open={addItem}
            onOpenChange={onAddItemChange}
          />
          <WalkInImportDialog
            eventId={eventId}
            sellerId={vendor._id}
            sellerName={name}
            open={importOpen}
            onOpenChange={setImportOpen}
          />
        </>
      )}
    </div>
  );
}
