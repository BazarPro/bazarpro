import { PageHeader } from '../../../../components/ui/page-header';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  Gift,
  HandHelping,
  MoreHorizontal,
  PackageX,
  QrCode,
  UserCircle,
  UserPlus,
  X,
} from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { helpsOnly } from '../../../../components/helpers/volunteerNames';
import { PendingChanges } from '../../../../components/layout/PendingChanges';
import { ItemRegistrationPanel } from '../../../../components/participation/ItemRegistrationPanel';
import { IntakeOfflineNotice } from '../../../../components/scanner/IntakeOfflineNotice';
import { TeamScanner } from '../../../../components/scanner/TeamScanner';
import { SellerNumberBadge } from '../../../../components/sellers/SellerNumberBadge';
import { Button } from '../../../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu';
import { PageSkeleton } from '../../../../components/ui/loading';
import { Notice } from '../../../../components/ui/notice';
import { SearchInput } from '../../../../components/ui/search-input';
import { WalkInBadge } from '../../../../components/walkIn/WalkInBadge';
import { WalkInSellerDialog } from '../../../../components/walkIn/WalkInSellerDialog';
import { useFeatureFlags } from '../../../../hooks/useFeatureFlags';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import type { Id } from '../../../../lib/api/types';
import { awaitsDonation } from '../../../../lib/donations';
import { PENDING_HASH } from '../../../../lib/pendingChanges';
import { matchingVendors, productMatcher } from '../../../../lib/productSearch';
import { sellerPath } from '../../../../lib/sellerPath';
import { readSetupFilter, SETUP_PARAMS, setupItems } from '../../../../lib/setupCounts';
import { formatDateTimeDE } from '../../../../lib/utils';
import { resolveEventFeatures } from '../../../../shared/eventFeatures';
import { InventoryItems } from './components/InventoryItems';
import { leftoversOf } from './components/leftovers';
import { LeftoversDialog, type LeftoversAction } from './components/LeftoversDialog';
import { OfflineQueueRefused } from './components/OfflineQueueRefused';
import type { ProductManagementTab } from './components/ProductManagementList';
import { RejectNotHandedIn } from './components/RejectNotHandedIn';
import { SaleConflictsCard } from './components/SaleConflictsCard';
import { SetupFilterBar } from './components/SetupFilterBar';
import { useInventory } from './components/useInventory';

/** Pause after typing before the search goes into the URL (back button, links) */
const URL_SEARCH_DELAY_MS = 300;

/** Every item of the bazaar; one seller and their items have a page of their own (SellerPage). */
export function ProductManagementPage() {
  const { t } = useTranslation('organizer');
  const eventId = useParams().eventId as Id<'events'>;
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isUndoInventoryActionsEnabled } = useFeatureFlags();
  const inventory = useInventory(eventId);
  const { access, disconnected, intake, changes, products, vendors, vendorById, event, now } =
    inventory;
  const { isLoading: rolesLoading, canManage, canLead, can } = access;
  const categories = useQuery(api.categories.getAllCategories);

  // URL-synced state
  const activeTab = (searchParams.get('tab') as ProductManagementTab) || 'all';
  const urlSearchTerm = searchParams.get('q') || '';
  // The "Rückgabe" tab with only what the cron returned after the bazaar (#305)
  const autoReturnedOnly = searchParams.get('returned') === 'auto';
  // One number of the plan for the set-up (#424)
  const setupFilter = readSetupFilter(searchParams);

  // Local state for immediate UI feedback while typing
  const [localSearchTerm, setLocalSearchTerm] = useState(urlSearchTerm);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  // Nobody found at the table: created with the name searched for
  const [walkInName, setWalkInName] = useState<string>();
  const [rejectOpen, setRejectOpen] = useState(false);
  const [leftoversAction, setLeftoversAction] = useState<LeftoversAction | null>(null);
  // Typing stays instant; filtering thousands of items may lag behind a little
  const deferredSearchTerm = useDeferredValue(localSearchTerm);
  // The search last written to the URL, to tell our own writes from the back button
  const writtenSearchTerm = useRef(urlSearchTerm);
  const searchRef = useRef<HTMLDivElement>(null);

  const pendingPanel = useRef<HTMLDetailsElement>(null);
  const hasPending = changes.count > 0;
  useEffect(() => {
    const panel = pendingPanel.current;
    if (location.hash !== PENDING_HASH || !panel) return;
    panel.open = true;
    panel.querySelector('summary')?.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'start' });
  }, [location.hash, location.key, hasPending, rolesLoading]);
  const paidVendorIds = useMemo(
    () => new Set(vendors?.filter((v) => v.paid).map((v) => v._id)),
    [vendors]
  );

  // Announced items nobody handed in, of sellers not paid out yet (their settlement is done)
  const notHandedIn = useMemo(
    () => products?.filter((p) => p.status === 'announced' && !paidVendorIds.has(p.vendorId)) ?? [],
    [products, paidVendorIds]
  );
  // Turning down is for the time before the bazaar ends; after the drop-off it is the moment
  const { dropoffEnd } = inventory;
  const canReject = can('intake') && !!event && event.endDate >= now;
  const dropoffOver = dropoffEnd !== undefined && dropoffEnd < now;
  const canRejectAll = canReject && notHandedIn.length > 0;
  // After the drop-off a notice asks for it; before, the button waits in the header menu
  const showRejectNotice = canRejectAll && dropoffOver;
  // After the bazaar: what is left goes back to the sellers, at night by the cron or here
  // at once from the "…" menu (#305)
  const leftovers = useMemo(
    () => leftoversOf(products, (id) => paidVendorIds.has(id), event?.endDate, now),
    [products, paidVendorIds, event?.endDate, now]
  );
  const canReturnLeftovers = can('return') && leftovers.length > 0;
  // Those released as a donation stay: a person confirms them (#423)
  const donations = useMemo(
    () => products?.filter((p) => awaitsDonation(p, event?.endDate, now)) ?? [],
    [products, event?.endDate, now]
  );
  const canDonateAll = can('return') && donations.length > 0 && !disconnected;

  // Helper to update URL params in a stable way
  const updateParams = (updates: Record<string, string | null>) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        Object.entries(updates).forEach(([key, value]) => {
          if (value === null || value === 'all' || value === '') {
            next.delete(key);
          } else {
            next.set(key, value);
          }
        });
        return next;
      },
      { replace: true, state: { keepScroll: true } }
    );
  };

  const setActiveTab = (tab: ProductManagementTab) =>
    updateParams({
      tab,
      returned: tab === 'returned' ? (searchParams.get('returned') ?? null) : null,
    });
  const setSearchTerm = (q: string) => updateParams({ q });

  // Sync local state when the URL changes from outside (e.g. back button)
  useEffect(() => {
    if (urlSearchTerm !== writtenSearchTerm.current) {
      writtenSearchTerm.current = urlSearchTerm;
      setLocalSearchTerm(urlSearchTerm);
    }
  }, [urlSearchTerm]);

  // Write the search to the URL once typing pauses, not on every key
  useEffect(() => {
    if (localSearchTerm === writtenSearchTerm.current) return;
    const { pathname } = window.location;
    const timer = setTimeout(() => {
      // Another page opened meanwhile, still on the way: do not go back to the items
      if (window.location.pathname !== pathname) return;
      writtenSearchTerm.current = localSearchTerm;
      setSearchTerm(localSearchTerm);
    }, URL_SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localSearchTerm]);

  const vendorSuggestions = useMemo(() => {
    if (!vendors) return [];
    // Who only helps has no items to find
    return matchingVendors(
      deferredSearchTerm,
      vendors.filter((vendor) => !helpsOnly(vendor))
    );
  }, [vendors, deferredSearchTerm]);

  // An item somebody chose on another page, e.g. after a scan
  useEffect(() => {
    const productId = (location.state as { productId?: string } | null)?.productId;
    if (!productId) return;
    setLocalSearchTerm(productId);
    updateParams({ q: productId, tab: 'all' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  // Close suggestions when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Only the items of one seller, from their page
  const sellerId = searchParams.get('seller');
  const onlySeller = sellerId ? vendorById.get(sellerId as Id<'users'>) : undefined;
  const filteredProducts = useMemo(() => {
    if (!products) return [];
    const matches = productMatcher(deferredSearchTerm, vendorById);
    return products.filter(
      (product) => (!sellerId || product.vendorId === sellerId) && matches(product)
    );
  }, [products, deferredSearchTerm, vendorById, sellerId]);

  // A single item, e.g. scanned: the field shows its title instead of the long ID
  const searchedItem = useMemo(
    () => (localSearchTerm ? products?.find((p) => p._id === localSearchTerm) : undefined),
    [products, localSearchTerm]
  );

  // Somebody without an account comes to the table and nothing matches their name
  const newSellerName = deferredSearchTerm.trim();
  const canCreateNamed =
    can('intake') &&
    !!event &&
    event.endDate >= now &&
    !disconnected &&
    !!vendors &&
    !!products &&
    deferredSearchTerm === localSearchTerm &&
    // A name, not a seller number or a scanned code
    /^[^\d]{2,}$/u.test(newSellerName) &&
    vendorSuggestions.length === 0 &&
    filteredProducts.length === 0;

  // Old links to one seller among the items
  const linkedSeller = searchParams.get('vendor');
  if (linkedSeller) {
    const settling = searchParams.get('mode') === 'payout';
    const to = sellerPath(eventId, linkedSeller, settling ? 'settlement' : undefined);
    return <Navigate to={to} replace state={location.state} />;
  }
  const openSeller = (sellerId: Id<'users'>, state?: object) =>
    navigate(sellerPath(eventId, sellerId), { state });

  if (rolesLoading) return <PageSkeleton variant="list" />;
  if (!canManage) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;

  return (
    <div className="page-wide space-y-6">
      {intake.refusedWith && intake.pending > 0 && (
        <OfflineQueueRefused
          message={intake.refusedWith}
          pending={t('products.offline.pending', { count: intake.pending })}
          retry={intake.retry}
          discard={intake.discard}
        />
      )}
      {intake.blocked && <IntakeOfflineNotice />}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <PageHeader title={t('products.title')} />
          {changes.count > 0 && (
            <details
              ref={pendingPanel}
              id={PENDING_HASH.slice(1)}
              className="mt-2 scroll-mt-24 rounded-xl border bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground"
            >
              <summary className="cursor-pointer font-medium">
                {changes.sales.length || intake.refusedWith
                  ? t('offlineChanges.pending', { ns: 'common', count: changes.count })
                  : t('products.offline.pending', { count: intake.pending })}
              </summary>
              <PendingChanges changes={changes} />
            </details>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex-1 md:w-80" ref={searchRef}>
            <div className="relative">
              <SearchInput
                placeholder={t('products.search')}
                // Room for the × at the end
                inputClassName="pr-10"
                value={searchedItem?.title ?? localSearchTerm}
                onChange={(e) => {
                  setLocalSearchTerm(e.target.value);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
              />
              {localSearchTerm && (
                <button
                  type="button"
                  className="absolute right-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={t('products.clearSearch')}
                  onClick={() => {
                    writtenSearchTerm.current = '';
                    setLocalSearchTerm('');
                    setSearchTerm('');
                  }}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {showSuggestions && vendorSuggestions.length > 0 && (
              <div className="absolute z-50 w-full mt-1 bg-popover border rounded-md shadow-lg overflow-hidden animate-in fade-in zoom-in-95">
                <div className="p-2 text-xs uppercase font-bold text-muted-foreground bg-muted/50">
                  {t('products.suggestions')}
                </div>
                {vendorSuggestions.map((v) => (
                  <button
                    key={v._id}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-accent text-left transition-colors"
                    onClick={() => openSeller(v._id)}
                  >
                    <UserCircle className="h-4 w-4 text-primary" />
                    <div className="flex flex-col">
                      <span className="flex items-center gap-1.5 font-medium">
                        {v.name}
                        <SellerNumberBadge number={v.sellerNumber} />
                        {v.managedByEventId && <WalkInBadge />}
                      </span>
                      {v.email && <span className="text-xs text-muted-foreground">{v.email}</span>}
                    </div>
                  </button>
                ))}
              </div>
            )}
            {showSuggestions && canCreateNamed && (
              <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-lg animate-in fade-in zoom-in-95">
                <div className="bg-muted/50 p-2 text-xs font-bold uppercase text-muted-foreground">
                  {t('walkIn.nobody')}
                </div>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-medium transition-colors hover:bg-accent"
                  onClick={() => {
                    setShowSuggestions(false);
                    setWalkInName(newSellerName);
                  }}
                >
                  <UserPlus className="h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 break-words">
                    {t('walkIn.createNamed', { name: newSellerName })}
                  </span>
                </button>
              </div>
            )}
          </div>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setIsScannerOpen(true)}
            className="h-10 w-10 shrink-0 shadow-sm"
            title={t('products.scan')}
            aria-label={t('products.scan')}
          >
            <QrCode className="h-5 w-5" />
          </Button>
          {/* Rarely needed: kept out of the way like the seller menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="h-10 w-10 shrink-0 shadow-sm"
                aria-label={t('products.moreActions')}
              >
                <MoreHorizontal className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-w-xs">
              <DropdownMenuItem asChild>
                <Link to={`/events/view/${eventId}/products/setup`}>
                  <Boxes /> {t('setupPlan.open')}
                </Link>
              </DropdownMenuItem>
              {canRejectAll && !showRejectNotice && (
                <DropdownMenuItem disabled={disconnected} onSelect={() => setRejectOpen(true)}>
                  <PackageX /> {t('products.rejectNotHandedIn')}
                  <span className="ml-auto pl-3 text-xs tabular-nums text-muted-foreground">
                    {notHandedIn.length}
                  </span>
                </DropdownMenuItem>
              )}
              {canReturnLeftovers && (
                <DropdownMenuItem
                  disabled={disconnected}
                  onSelect={() => setLeftoversAction('return')}
                >
                  <HandHelping /> {t('products.returnLeftovers')}
                  <span className="ml-auto pl-3 text-xs tabular-nums text-muted-foreground">
                    {leftovers.length}
                  </span>
                </DropdownMenuItem>
              )}
              {canDonateAll && (
                <DropdownMenuItem onSelect={() => setLeftoversAction('donate')}>
                  <Gift /> {t('team.allMenu', { ns: 'leftovers' })}
                  <span className="ml-auto pl-3 text-xs tabular-nums text-muted-foreground">
                    {donations.length}
                  </span>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <SaleConflictsCard eventId={eventId} canResolve={can('payout')} />

      {event && !disconnected && <ItemRegistrationPanel event={event} canSwitch={canLead} />}

      {/* After the drop-off: turn down the rest at once */}
      {showRejectNotice && (
        <Notice
          icon={PackageX}
          title={
            dropoffOver && dropoffEnd !== undefined
              ? t('products.dropoffEnded', { time: formatDateTimeDE(dropoffEnd) })
              : undefined
          }
          action={
            <Button
              variant="outline"
              className="gap-2"
              disabled={disconnected}
              onClick={() => setRejectOpen(true)}
            >
              <PackageX className="h-4 w-4" /> {t('products.rejectNotHandedIn')}
            </Button>
          }
        >
          {dropoffOver
            ? t('products.notHandedIn', { count: notHandedIn.length })
            : t('products.notHandedInYet', { count: notHandedIn.length })}
        </Notice>
      )}

      {sellerId && vendors && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-4 py-2.5 text-sm"
          data-testid="seller-filter"
        >
          <UserCircle className="size-4 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1 wrap-anywhere">
            <Trans
              i18nKey="products.onlySeller"
              ns="organizer"
              values={{ name: onlySeller?.name ?? '-' }}
              components={{
                seller: (
                  <Link className="font-semibold underline" to={sellerPath(eventId, sellerId)} />
                ),
              }}
            />
          </span>
          <Button variant="ghost" size="sm" onClick={() => updateParams({ seller: null })}>
            <X /> {t('products.showAllSellers')}
          </Button>
        </div>
      )}

      {setupFilter && (
        <SetupFilterBar
          eventId={eventId}
          filter={setupFilter}
          categories={categories}
          onClear={() =>
            updateParams(Object.fromEntries(SETUP_PARAMS.map((param) => [param, null])))
          }
        />
      )}

      <InventoryItems
        inventory={inventory}
        items={
          setupFilter ? setupItems(filteredProducts, setupFilter, categories) : filteredProducts
        }
        tab={activeTab}
        onTabChange={setActiveTab}
        filterKey={`${sellerId}|${deferredSearchTerm}|${JSON.stringify(setupFilter)}`}
        autoReturnedOnly={autoReturnedOnly}
        onAutoReturnedOnlyChange={(only) => updateParams({ returned: only ? 'auto' : null })}
      />

      <WalkInSellerDialog
        eventId={eventId}
        vendors={vendors}
        initialName={walkInName}
        open={walkInName !== undefined}
        onOpenChange={(open) => !open && setWalkInName(undefined)}
        onCreated={(sellerId) => openSeller(sellerId, { addItem: true })}
        onOpenSeller={(sellerId) => openSeller(sellerId)}
      />
      <RejectNotHandedIn
        eventId={eventId}
        items={notHandedIn}
        open={rejectOpen}
        onOpenChange={setRejectOpen}
      />
      <LeftoversDialog
        eventId={eventId}
        action={leftoversAction}
        items={leftoversAction === 'donate' ? donations : leftovers}
        undoEnabled={isUndoInventoryActionsEnabled}
        purpose={event ? resolveEventFeatures(event).donationPurpose : undefined}
        onClose={() => setLeftoversAction(null)}
      />
      <TeamScanner eventId={eventId} open={isScannerOpen} onOpenChange={setIsScannerOpen} />
    </div>
  );
}
