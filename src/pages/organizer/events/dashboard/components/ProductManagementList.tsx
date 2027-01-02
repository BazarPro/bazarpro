import { formatItemPrice } from '../../../../../lib/productDisplay';
import { EmptyState } from '../../../../../components/ui/empty-state';
import {
  CheckCircle2,
  HandHelping,
  Ban,
  ShoppingCart,
  Undo2,
  UserCircle,
  Image as ImageIcon,
  DollarSign,
  Gift,
  StickyNote,
  Pencil,
  Trash2,
  Receipt,
  PackageX,
  MoonStar,
  Filter,
  List,
  MoreHorizontal,
  Printer,
  SearchX,
  type LucideProps,
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { Badge } from '../../../../../components/ui/badge';
import { Button } from '../../../../../components/ui/button';
import { Notice } from '../../../../../components/ui/notice';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../../components/ui/dropdown-menu';
import { StorageImage } from '../../../../../components/ui/StorageImage';
import type { Id } from '../../../../../lib/api/types';
import { discountedPrice } from '../../../../../shared/eventFeatures';
import type { InventoryActionType } from '../../../../../hooks/useInventoryActions';
import type { ProductWithStatus } from './inventoryTypes';
import { cn, formatPrice } from '../../../../../lib/utils';
import { getEventProductStatusTitle } from '../../../../../lib/eventProductStatus';
import { isStillThere } from '../../../../../lib/donations';
import { priceSourceLabel } from '../../../../../lib/saleBreakdown';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../../../components/ui/tabs';
import { Pagination } from '../../../../../components/ui/pagination';
import { WalkInBadge } from '../../../../../components/walkIn/WalkInBadge';
import { useTranslation } from 'react-i18next';
import type { HelperPermission } from '../../../../../shared/constants';

export type ProductManagementTab =
  | 'all'
  | 'announced'
  | 'available'
  | 'sold'
  | 'returned'
  | 'donated'
  | 'rejected';

interface ProductManagementListProps {
  products: ProductWithStatus[];
  resolveVendorName: (vendorId: Id<'users'>) => string;
  isWalkInVendor: (vendorId: Id<'users'>) => boolean;
  /** Paid-out sellers are settled: their items can no longer be sold, returned or undone */
  isVendorPaid: (vendorId: Id<'users'>) => boolean;
  /** Settled by bank transfer: what was not sold still waits for them */
  stillPicksUp: (vendorId: Id<'users'>) => boolean;
  /** Selling is over: giving back is what comes next, not selling */
  over: boolean;
  /** On the seller's own page the name would stand in every row */
  showSeller?: boolean;
  isSubmitting: boolean;
  /** Offline in the browser: not even the intake is kept (#492) */
  intakeBlocked: boolean;
  /** Offline: whatever the device does not keep waits for the connection */
  disconnected: boolean;
  isUndoInventoryActionsEnabled: boolean;
  /** What the viewer may do (useEventAccess); buttons for the rest are left out */
  can: (permission: HelperPermission) => boolean;
  activeTab: ProductManagementTab;
  onTabChange: (tab: ProductManagementTab) => void;
  onTriggerConfirm: (
    type: InventoryActionType,
    eventProductId: Id<'eventProducts'>,
    productTitle: string,
    price: number,
    discountPercent?: number
  ) => void;
  /** Sold at the cash desk, with the buyer's other items */
  onAddToCheckout: (product: ProductWithStatus) => void;
  onNavigateToProduct: (productId: Id<'products'>) => void;
  /** The purchase a sold item was bought with */
  onShowReceipt: (productId: Id<'products'>) => void;
  onSelectVendor: (vendorId: Id<'users'>) => void;
  /** Items of walk-in sellers: the organizer edits and deletes them for the seller */
  onEditWalkInProduct: (product: ProductWithStatus) => void;
  onDeleteWalkInProduct: (product: ProductWithStatus) => void;
  /** A rejected item is announced again */
  onUndoRejection: (product: ProductWithStatus) => void;
  /** The bazaar is over and the item released: it can be recorded as donated (#423) */
  awaitsDonation: (product: ProductWithStatus) => boolean;
  /** For a seller without an account: release an item as a donation, or take that back */
  onReleaseDonation?: (product: ProductWithStatus) => void;
  /** Nobody finds an unsold item, or it turned up again (#495) */
  onSetMissing: (product: ProductWithStatus, missing: boolean) => void;
  /** What the bazaar gives donations to, and the list to hand over with them (#423) */
  donationPurpose?: string;
  onPrintDonations: (items: ProductWithStatus[]) => void;
  /** Changes with the search, so the list starts on page 1 again */
  filterKey: string;
  /** The "Rückgabe" tab shows only what the cron returned after the bazaar (#305) */
  autoReturnedOnly: boolean;
  onAutoReturnedOnlyChange: (only: boolean) => void;
}

const ITEMS_PER_PAGE = 30;

const TABS: {
  value: ProductManagementTab;
  icon: React.ComponentType<LucideProps>;
}[] = [
  { value: 'all', icon: ImageIcon },
  { value: 'announced', icon: CheckCircle2 },
  { value: 'available', icon: ShoppingCart },
  { value: 'sold', icon: DollarSign },
  { value: 'returned', icon: HandHelping },
  { value: 'donated', icon: Gift },
  { value: 'rejected', icon: PackageX },
];

// The same tones as the dots in "Meine Artikel" (MyProductParts): green is "on sale",
// blue stays for actions
const STATUS_BADGE: Record<string, React.ComponentProps<typeof Badge>['variant']> = {
  announced: 'outline',
  available: 'success',
  reserved: 'warning',
  sold: 'secondary',
  returned: 'warning',
  rejected: 'danger',
  donated: 'secondary',
};

/** Unsold and nobody handed it back in person, so it should still lie somewhere */
const shouldBeHere = (product: ProductWithStatus) =>
  isStillThere(product) || (product.status === 'returned' && !!product.returnedBySettlement);

const isUndecided = (product: ProductWithStatus) =>
  product.status === 'announced' || isStillThere(product);

/** Compact rows: small fixed thumbnail, item and seller, status, price and the next action. */
export function ProductManagementList({
  products,
  resolveVendorName,
  isWalkInVendor,
  isVendorPaid,
  stillPicksUp,
  over,
  showSeller = true,
  isSubmitting,
  intakeBlocked,
  disconnected,
  isUndoInventoryActionsEnabled,
  can,
  activeTab,
  onTabChange,
  onTriggerConfirm,
  onAddToCheckout,
  onNavigateToProduct,
  onShowReceipt,
  onSelectVendor,
  onEditWalkInProduct,
  onDeleteWalkInProduct,
  onUndoRejection,
  awaitsDonation,
  onReleaseDonation,
  onSetMissing,
  donationPurpose,
  onPrintDonations,
  filterKey,
  autoReturnedOnly,
  onAutoReturnedOnlyChange,
}: ProductManagementListProps) {
  const { t } = useTranslation('organizer');
  const [currentPage, setCurrentPage] = useState(1);

  // Reset pagination when the tab or the search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, filterKey, autoReturnedOnly]);

  const countFor = (tab: ProductManagementTab) =>
    tab === 'all' ? products.length : products.filter((p) => p.status === tab).length;
  // Rejections and donations are rare: their tabs only show once there is one
  const tabs = TABS.filter(
    ({ value }) =>
      (value !== 'rejected' && value !== 'donated') || activeTab === value || countFor(value) > 0
  );
  const autoReturnedCount = products.filter(
    (p) => p.status === 'returned' && p.autoReturnedAt !== undefined
  ).length;
  const onlyAuto = autoReturnedOnly && autoReturnedCount > 0;

  return (
    <Tabs
      value={activeTab}
      onValueChange={(v) => onTabChange(v as ProductManagementTab)}
      className="w-full"
    >
      <TabsList
        className={cn(
          // Phones: one row that scrolls sideways instead of two uneven rows
          'mb-4 flex h-auto w-full justify-start overflow-x-auto scroll-edges [scrollbar-width:none] md:grid',
          { 5: 'md:grid-cols-5', 6: 'md:grid-cols-6', 7: 'md:grid-cols-7' }[tabs.length]
        )}
        id="product-list-top"
      >
        {tabs.map((tab) => (
          <TabsTrigger
            key={tab.value}
            value={tab.value}
            className="shrink-0 gap-1.5 px-2.5 py-1.5 text-xs sm:text-sm md:px-1"
          >
            <tab.icon className="h-4 w-4 hidden sm:block" />
            {tab.value === 'donated'
              ? t('list.donated', { ns: 'leftovers' })
              : t(`list.${tab.value}`)}
            <span className="text-xs text-muted-foreground tabular-nums">
              {countFor(tab.value)}
            </span>
          </TabsTrigger>
        ))}
      </TabsList>

      {tabs.map((tab) => {
        const filtered = products.filter(
          (p) =>
            (tab.value === 'all' || p.status === tab.value) &&
            !(tab.value === 'returned' && onlyAuto && p.autoReturnedAt === undefined)
        );
        // The newest sale first: "Verkauf korrigieren" at the desk is about the one just booked
        if (tab.value === 'sold') {
          filtered.sort((a, b) => (b.sale?.soldAt ?? 0) - (a.sale?.soldAt ?? 0));
        }
        const totalPages = Math.ceil(filtered.length / ITEMS_PER_PAGE);
        const paginated = filtered.slice(
          (currentPage - 1) * ITEMS_PER_PAGE,
          currentPage * ITEMS_PER_PAGE
        );

        return (
          <TabsContent key={tab.value} value={tab.value} className="mt-0 space-y-4">
            {/* What the cron returned after the bazaar: which items, to clear up (#305) */}
            {tab.value === 'returned' && autoReturnedCount > 0 && (
              <Notice
                icon={MoonStar}
                title={t('list.autoReturnedTitle', { count: autoReturnedCount })}
                data-testid="auto-returned-notice"
                action={
                  <Button
                    variant="outline"
                    className="gap-2"
                    aria-pressed={onlyAuto}
                    onClick={() => onAutoReturnedOnlyChange(!onlyAuto)}
                  >
                    {onlyAuto ? <List className="h-4 w-4" /> : <Filter className="h-4 w-4" />}
                    {onlyAuto ? t('list.showAllReturned') : t('list.showAutoReturned')}
                  </Button>
                }
              >
                {t('list.autoReturnedText')}
              </Notice>
            )}
            {/* Whom they are for and a list to go with them */}
            {tab.value === 'donated' && filtered.length > 0 && (
              <Notice
                icon={Gift}
                title={
                  donationPurpose
                    ? t('team.purpose', { ns: 'leftovers', purpose: donationPurpose })
                    : t('team.listTitle', { ns: 'leftovers' })
                }
                data-testid="donation-list"
                action={
                  <Button
                    variant="outline"
                    className="gap-2"
                    onClick={() => onPrintDonations(filtered)}
                  >
                    <Printer className="h-4 w-4" /> {t('team.printList', { ns: 'leftovers' })}
                  </Button>
                }
              >
                {t('team.listText', { ns: 'leftovers' })}
              </Notice>
            )}
            {filtered.length === 0 ? (
              <EmptyState title={t('list.empty')} />
            ) : (
              <ul className="divide-y rounded-xl border bg-card shadow-xs">
                {paginated.map((product) => (
                  <ProductRow
                    key={product._id}
                    product={product}
                    vendorName={resolveVendorName(product.vendorId)}
                    isWalkInVendor={isWalkInVendor(product.vendorId)}
                    isVendorPaid={isVendorPaid(product.vendorId)}
                    stillPicksUp={stillPicksUp(product.vendorId)}
                    over={over}
                    showSeller={showSeller}
                    isSubmitting={isSubmitting}
                    intakeBlocked={intakeBlocked}
                    disconnected={disconnected}
                    isUndoInventoryActionsEnabled={isUndoInventoryActionsEnabled}
                    can={can}
                    onTriggerConfirm={onTriggerConfirm}
                    onAddToCheckout={onAddToCheckout}
                    onNavigateToProduct={onNavigateToProduct}
                    onShowReceipt={onShowReceipt}
                    onSelectVendor={onSelectVendor}
                    onEditWalkInProduct={onEditWalkInProduct}
                    onDeleteWalkInProduct={onDeleteWalkInProduct}
                    onUndoRejection={onUndoRejection}
                    awaitsDonation={awaitsDonation(product)}
                    onReleaseDonation={onReleaseDonation}
                    onSetMissing={onSetMissing}
                  />
                ))}
              </ul>
            )}

            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              scrollRefId="product-list-top"
            />
          </TabsContent>
        );
      })}
    </Tabs>
  );
}

function ProductRow({
  product,
  vendorName,
  isWalkInVendor,
  isVendorPaid,
  stillPicksUp,
  over,
  showSeller,
  isSubmitting,
  intakeBlocked,
  disconnected,
  isUndoInventoryActionsEnabled,
  can,
  onTriggerConfirm,
  onAddToCheckout,
  onNavigateToProduct,
  onShowReceipt,
  onSelectVendor,
  onEditWalkInProduct,
  onDeleteWalkInProduct,
  onUndoRejection,
  awaitsDonation,
  onReleaseDonation,
  onSetMissing,
}: {
  product: ProductWithStatus;
  vendorName: string;
  isWalkInVendor: boolean;
  isVendorPaid: boolean;
  stillPicksUp: boolean;
  over: boolean;
  showSeller: boolean;
  isSubmitting: boolean;
  intakeBlocked: boolean;
  disconnected: boolean;
  isUndoInventoryActionsEnabled: boolean;
  can: ProductManagementListProps['can'];
  onTriggerConfirm: ProductManagementListProps['onTriggerConfirm'];
  onAddToCheckout: ProductManagementListProps['onAddToCheckout'];
  onNavigateToProduct: (productId: Id<'products'>) => void;
  onShowReceipt: (productId: Id<'products'>) => void;
  onSelectVendor: (vendorId: Id<'users'>) => void;
  onEditWalkInProduct: (product: ProductWithStatus) => void;
  onDeleteWalkInProduct: (product: ProductWithStatus) => void;
  onUndoRejection: (product: ProductWithStatus) => void;
  awaitsDonation: boolean;
  onReleaseDonation: ProductManagementListProps['onReleaseDonation'];
  onSetMissing: ProductManagementListProps['onSetMissing'];
}) {
  const { t } = useTranslation('organizer');
  // Sellers without account cannot fix their items themselves
  const canChangeForSeller =
    can('intake') &&
    isWalkInVendor &&
    !isVendorPaid &&
    (product.status === 'announced' || product.status === 'available');
  // Rarely needed, so behind the "…": taken in by mistake (#469), not to be found (#495)
  const shownStatus =
    product.status === 'available' && product.reserved ? 'reserved' : product.status;
  const canUndoAcceptance = isStillThere(product) && !isVendorPaid && can('intake');
  const canMarkMissing = can('return') && (product.missing || shouldBeHere(product));
  const canReturn = product.status === 'available' && (!isVendorPaid || stillPicksUp);
  const trigger = (type: InventoryActionType) =>
    onTriggerConfirm(
      type,
      product.eventProductId,
      product.title,
      product.price,
      product.discountPercent
    );

  return (
    <li className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          type="button"
          onClick={() => onNavigateToProduct(product._id)}
          className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-muted"
          aria-label={t('list.open', { title: product.title })}
        >
          {product.images?.[0] ? (
            <StorageImage
              storageId={product.images[0]}
              sizes="56px"
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            <ImageIcon className="m-auto h-6 w-6 text-muted-foreground/40" />
          )}
        </button>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <button
              type="button"
              onClick={() => onNavigateToProduct(product._id)}
              className="min-w-0 break-words text-left font-medium hover:underline"
            >
              {product.title}
            </button>
            <Badge variant={STATUS_BADGE[shownStatus]} className="shrink-0">
              {getEventProductStatusTitle(shownStatus)}
            </Badge>
            {product.pendingChange && (
              <Badge variant="outline" className="bg-warning-soft text-warning-soft-foreground">
                {t('offlineChanges.local', { ns: 'common' })}
              </Badge>
            )}
            {product.status === 'returned' && product.autoReturnedAt !== undefined && (
              <Badge
                variant="outline"
                className="shrink-0 gap-1 text-muted-foreground"
                title={t('list.autoReturnedHint')}
              >
                <MoonStar className="h-3 w-3" /> {t('list.autoReturnedBadge')}
              </Badge>
            )}
            {product.missing && (
              <Badge
                variant="outline"
                className="shrink-0 gap-1 bg-warning-soft text-warning-soft-foreground"
              >
                <SearchX className="h-3 w-3" /> {t('missing.badge')}
              </Badge>
            )}
            {product.donationReleased && isUndecided(product) && (
              <Badge
                variant="outline"
                className="shrink-0 gap-1"
                title={t('team.badgeHint', { ns: 'leftovers' })}
              >
                <Gift className="h-3 w-3" /> {t('team.badge', { ns: 'leftovers' })}
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {showSeller && (
              <button
                type="button"
                onClick={() => onSelectVendor(product.vendorId)}
                // Long names wrap left-aligned, the icon stays at the first line
                className="flex min-w-0 items-start gap-1 text-left hover:text-primary hover:underline"
              >
                <UserCircle className="mt-0.5 h-3 w-3 shrink-0" />
                {vendorName}
              </button>
            )}
            {showSeller && isWalkInVendor && <WalkInBadge className="px-1.5 py-0" />}
            {canChangeForSeller && (
              <>
                <button
                  type="button"
                  onClick={() => onEditWalkInProduct(product)}
                  disabled={disconnected}
                  className="flex items-center gap-1 hover:text-primary hover:underline"
                >
                  <Pencil className="h-3 w-3" /> {t('list.edit')}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteWalkInProduct(product)}
                  disabled={disconnected}
                  className="flex items-center gap-1 hover:text-destructive hover:underline"
                >
                  <Trash2 className="h-3 w-3" /> {t('list.delete')}
                </button>
                {onReleaseDonation && (
                  <button
                    type="button"
                    onClick={() => onReleaseDonation(product)}
                    className="flex items-center gap-1 hover:text-primary hover:underline"
                  >
                    <Gift className="h-3 w-3" />
                    {t(product.donationReleased ? 'team.takeBack' : 'team.release', {
                      ns: 'leftovers',
                    })}
                  </button>
                )}
              </>
            )}
            {product.internalNote && (
              <span className="flex min-w-0 items-center gap-1 text-warning-soft-foreground">
                <StickyNote className="h-3 w-3 shrink-0" />
                <span className="truncate">{product.internalNote}</span>
              </span>
            )}
            {product.donationLabelOutdated && isUndecided(product) && (
              <span className="text-warning-soft-foreground">
                {t('team.labelOutdated', { ns: 'leftovers' })}
              </span>
            )}
            {product.moderation && (
              <span className="text-destructive" title={product.moderation.reason}>
                {t('list.hidden')}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap sm:justify-end">
        <div className="shrink-0 tabular-nums sm:text-right">
          {product.pendingPaid !== undefined ? (
            <div className="font-semibold">{formatPrice(product.pendingPaid)} €</div>
          ) : product.sale ? (
            <>
              <div className="font-semibold">{formatPrice(product.sale.totalAmount)} €</div>
              {product.sale.totalAmount < product.sale.listPrice - 0.005 && (
                <div className="text-xs text-muted-foreground">
                  <span className="line-through">{formatItemPrice(product.sale.listPrice)}</span>{' '}
                  {priceSourceLabel(product.sale)}
                </div>
              )}
            </>
          ) : product.discountPercent ? (
            <>
              <div className="font-semibold">
                {formatItemPrice(discountedPrice(product.price, product.discountPercent))}
              </div>
              <div className="text-xs text-muted-foreground">
                <span className="line-through">{formatItemPrice(product.price)}</span>{' '}
                <span className="rounded-sm bg-tag px-1 font-semibold text-tag-foreground">
                  −{product.discountPercent} %
                </span>
              </div>
            </>
          ) : (
            <div className="font-semibold">{formatItemPrice(product.price)}</div>
          )}
        </div>

        {/* Phones: the rest of the row; below the price where a high one or large text
            leaves too little room */}
        <div className="flex justify-end gap-2 max-sm:flex-1 sm:w-56 sm:shrink-0">
          {isVendorPaid &&
            !canReturn &&
            product.status !== 'sold' &&
            !(awaitsDonation && can('return')) && (
              <span className="self-center text-xs text-muted-foreground">{t('list.settled')}</span>
            )}

          {product.status === 'announced' && !isVendorPaid && can('intake') && (
            <Button
              variant="soft"
              className="flex-1 gap-2"
              onClick={() => trigger('markAvailable')}
              disabled={isSubmitting || intakeBlocked}
            >
              <CheckCircle2 className="h-4 w-4" /> {t('list.accept')}
            </Button>
          )}

          {product.status === 'rejected' && can('intake') && (
            <Button
              variant="ghost"
              className="flex-1 gap-2"
              onClick={() => onUndoRejection(product)}
              disabled={isSubmitting || disconnected}
            >
              <Undo2 className="h-4 w-4" /> {t('list.undoRejection')}
            </Button>
          )}

          {awaitsDonation && can('return') && (
            <Button
              variant="soft"
              className="flex-1 gap-2"
              onClick={() => trigger('donate')}
              disabled={isSubmitting}
              aria-label={t('team.confirmAction', { ns: 'leftovers' })}
            >
              <Gift className="h-4 w-4" /> {t('team.confirmShort', { ns: 'leftovers' })}
            </Button>
          )}

          {canReturn && over && can('return') && !awaitsDonation && (
            <Button
              variant="soft"
              className="flex-1 gap-2"
              onClick={() => trigger('return')}
              disabled={isSubmitting || intakeBlocked}
            >
              <HandHelping className="h-4 w-4" /> {t('list.return')}
            </Button>
          )}
          {product.status === 'available' &&
            !isVendorPaid &&
            can('sale') &&
            !(awaitsDonation && can('return')) &&
            (over && can('return') ? (
              // A late sale is the exception
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onAddToCheckout(product)}
                disabled={isSubmitting}
                title={t('list.sell')}
                aria-label={t('list.sell')}
              >
                <ShoppingCart className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                // One per row: quiet, the item stays what the eye reads first
                variant="ghost"
                className="flex-1 gap-2 text-primary hover:text-primary"
                onClick={() => onAddToCheckout(product)}
                disabled={isSubmitting}
              >
                <ShoppingCart className="h-4 w-4" /> {t('list.sell')}
              </Button>
            ))}
          {canReturn && can('return') && (!over || awaitsDonation) && (
            <Button
              variant="outline"
              size="icon"
              onClick={() => trigger('return')}
              disabled={isSubmitting || intakeBlocked}
              title={t('list.return')}
              aria-label={t('list.return')}
            >
              {/* A hand giving it back, not an arrow: the arrow is "cancel the sale" */}
              <HandHelping className="h-4 w-4" />
            </Button>
          )}

          {product.status === 'sold' && product.pendingPaid === undefined && (
            <>
              {(can('sale') || can('cashSummary')) && (
                <Button
                  variant="ghost"
                  className="flex-1 gap-2"
                  onClick={() => onShowReceipt(product._id)}
                  aria-label={t('receipts.show')}
                  title={t('receipts.show')}
                >
                  <Receipt className="h-4 w-4" /> {t('receipts.file')}
                </Button>
              )}
              {isUndoInventoryActionsEnabled && !isVendorPaid && can('sale') && (
                <Button
                  variant="ghost"
                  onClick={() => trigger('undoSale')}
                  disabled={disconnected}
                  title={t('list.cancelSale')}
                  aria-label={t('list.cancelSale')}
                  className="flex-1 gap-2 text-destructive hover:bg-danger-soft hover:text-danger-soft-foreground"
                >
                  <Ban className="h-4 w-4" /> {t('list.cancelShort')}
                </Button>
              )}
            </>
          )}

          {product.status === 'returned' &&
            isUndoInventoryActionsEnabled &&
            !isVendorPaid &&
            !awaitsDonation &&
            can('return') && (
              <Button
                variant="ghost"
                className="flex-1 gap-2"
                onClick={() => trigger('undoReturn')}
                disabled={disconnected}
              >
                <Undo2 className="h-4 w-4" /> {t('list.undo')}
              </Button>
            )}

          {product.status === 'donated' &&
            isUndoInventoryActionsEnabled &&
            !isVendorPaid &&
            can('return') && (
              <Button
                variant="ghost"
                className="flex-1 gap-2"
                onClick={() => trigger('undoDonation')}
                disabled={disconnected}
              >
                <Undo2 className="h-4 w-4" /> {t('list.undo')}
              </Button>
            )}

          {(canUndoAcceptance || canMarkMissing) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  aria-label={t('list.moreFor', { title: product.title })}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canUndoAcceptance && (
                  <DropdownMenuItem
                    disabled={isSubmitting || intakeBlocked}
                    onSelect={() => trigger('undoAcceptance')}
                  >
                    <Undo2 /> {t('list.undoAcceptance')}
                  </DropdownMenuItem>
                )}
                {canMarkMissing && (
                  <DropdownMenuItem
                    disabled={disconnected}
                    onSelect={() => onSetMissing(product, !product.missing)}
                  >
                    <SearchX /> {t(product.missing ? 'missing.foundAgain' : 'missing.notFound')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    </li>
  );
}
