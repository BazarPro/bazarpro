import { SearchInput } from '../../../../components/ui/search-input';
import { ConfirmDialog } from '../../../../components/ui/confirm-dialog';
import { Notice } from '../../../../components/ui/notice';
import { useDeferredValue, useEffect, useMemo, useState, useRef } from 'react';
import { countryName } from '../../../../i18n/countries';
import { useMutation, useOptionalQuery, useQuery } from '../../../../lib/api/react';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { helpsOnly } from '../../../../components/helpers/volunteerNames';
import { InviteDialog } from '../../../../components/invitations/InviteDialog';
import { Link, useNavigate, useParams, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../../../lib/api/functions';
import type { Id } from '../../../../lib/api/types';
import { useFeatureFlags } from '../../../../hooks/useFeatureFlags';
import {
  useInventoryActions,
  WORKS_OFFLINE,
  type InventoryActionType,
} from '../../../../hooks/useInventoryActions';
import type { ProductWithStatus } from './components/inventoryTypes';
import {
  ProductManagementList,
  type ProductManagementTab,
} from './components/ProductManagementList';
import { TeamScanner } from '../../../../components/scanner/TeamScanner';
import { WalkInProductDialog } from '../../../../components/walkIn/WalkInProductDialog';
import { WalkInImportDialog } from '../../../../components/walkIn/WalkInImportDialog';
import { UnifiedReturnDialog } from '../../../../components/products/UnifiedReturnDialog';
import { resolveEventFeatures, sellerTimes } from '../../../../shared/eventFeatures';
import { InventoryConfirmDialog } from './components/InventoryConfirmDialog';
import { LeftoversDialog, type LeftoversAction } from './components/LeftoversDialog';
import { leftoversOf } from './components/leftovers';
import { downloadDonationList } from '../../../../lib/donationListPdf';
import { WalkInSellerDialog } from '../../../../components/walkIn/WalkInSellerDialog';
import { IntakeOfflineNotice } from '../../../../components/scanner/IntakeOfflineNotice';
import { useEarlyIntakeText } from '../../../../components/scanner/EarlyIntakeDialog';
import { earlyIntake } from '../../../../lib/intakeTime';
import { lacksAddress } from '../../../../lib/walkInDetails';
import { toast } from 'sonner';
import {
  Boxes,
  X,
  UserCircle,
  QrCode,
  Mail,
  Phone,
  CheckCircle2,
  DollarSign,
  ChevronDown,
  ChevronUp,
  MapPin,
  Package,
  FileUp,
  Gift,
  Ban,
  PackageX,
  MoreHorizontal,
  UserCheck,
  ShieldCheck,
  SlidersHorizontal,
  HandHelping,
  Pencil,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { Button } from '../../../../components/ui/button';
import { Badge } from '../../../../components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '../../../../components/ui/tabs';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu';
import { getUserFacingErrorMessage } from '../../../../lib/errors';
import { SellerPayoutChoice } from '../../../../components/payouts/SellerPayoutChoice';
import { awaitsDonation } from '../../../../lib/donations';
import { VendorSettlement } from './components/VendorSettlement';
import { SaleConflictsCard } from './components/SaleConflictsCard';
import { PendingChanges } from '../../../../components/layout/PendingChanges';
import { PENDING_HASH, usePendingChanges } from '../../../../lib/pendingChanges';
import { useDisconnected } from '../../../../lib/offlineMode';
import { useOfflineIntake } from '../../../../lib/offlineActions';
import { OfflineQueueRefused } from './components/OfflineQueueRefused';
import { useOfflinePreparation } from '../../../../lib/offlinePrefetch';
import { WalkInBadge } from '../../../../components/walkIn/WalkInBadge';
import type { VendorWithCalculations } from '../../../../lib/api/types';
import { SellerNumberBadge } from '../../../../components/sellers/SellerNumberBadge';
import { SortMarkBadge } from '../../../../components/sellers/SortMarkBadge';
import { SellerPrintMenu } from '../../../../components/sellers/SellerPrintMenu';
import { SellerNoteLines } from '../../../../components/sellers/details/SellerNoteLines';
import { SellerIdCheck } from '../../../../components/sellers/SellerIdCheck';
import { FeeGroupCheck } from '../../../../components/sellers/FeeGroupCheck';
import { FeeGroupBadge, FeeGroupSubMenu } from '../../../../components/sellers/FeeGroupBadge';
import { useAssignMissingSellerNumbers } from '../../../../hooks/useAssignMissingSellerNumbers';
import { matchingVendors, productMatcher } from '../../../../lib/productSearch';
import { addToCachedCart } from '../../../../lib/checkout';
import {
  HelperRoleDialog,
  type HelperAction,
} from '../../../../components/helpers/HelperRoleDialog';
import { ItemRegistrationPanel } from '../../../../components/participation/ItemRegistrationPanel';
import { ExcludedBadge } from '../../../../components/participation/ExcludedBadge';
import {
  ExclusionDialog,
  type ExclusionMode,
} from '../../../../components/participation/ExclusionDialog';
import { formatDateTimeDE } from '../../../../lib/utils';
import { useNowPassing } from '../../../../hooks/useNowPassing';

import { SetupFilterBar } from './components/SetupFilterBar';
import { readSetupFilter, SETUP_PARAMS, setupItems } from '../../../../lib/setupCounts';
import { useTranslation } from 'react-i18next';
import { PageSkeleton } from '../../../../components/ui/loading';
import { useChange } from '../../../../hooks/useChange';

/** Titles named before accepting everything of a seller */
const MAX_LISTED_ITEMS = 8;

/** Pause after typing before the search goes into the URL (back button, links) */
const URL_SEARCH_DELAY_MS = 300;

type ManagedProduct = ProductWithStatus;

export function ProductManagementPage() {
  const { t } = useTranslation('organizer');
  const params = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const eventId = params.eventId as Id<'events'>;
  const { isUndoInventoryActionsEnabled } = useFeatureFlags();
  const disconnected = useDisconnected();
  const intake = useOfflineIntake(eventId, ({ done, refused }) => {
    if (refused > 0) toast.warning(t('products.offline.refused', { count: refused }));
    else toast.success(t('products.offline.replayed', { count: done }));
  });
  const { performAction, isSubmitting } = useInventoryActions(intake);

  // URL-synced state
  const activeTab = (searchParams.get('tab') as ProductManagementTab) || 'all';
  const urlSearchTerm = searchParams.get('q') || '';
  const selectedVendorId = searchParams.get('vendor') as Id<'users'> | null;
  const openSettlement = searchParams.get('mode') === 'payout';
  // The "Rückgabe" tab with only what the cron returned after the bazaar (#305)
  const autoReturnedOnly = searchParams.get('returned') === 'auto';
  // One number of the plan for the set-up (#424)
  const setupFilter = readSetupFilter(searchParams);

  // Local state for immediate UI feedback while typing
  const [localSearchTerm, setLocalSearchTerm] = useState(urlSearchTerm);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [sellerMode, setSellerMode] = useState<'acceptance' | 'payout'>('acceptance');
  const { run: runBulk, busy: isBulkSubmitting } = useChange();
  const [isContactExpanded, setIsContactExpanded] = useState(false);
  const [walkInProductOpen, setWalkInProductOpen] = useState(false);
  const [walkInImportOpen, setWalkInImportOpen] = useState(false);
  const [walkInDetailsOpen, setWalkInDetailsOpen] = useState(false);
  // Nobody found at the table: created with the name searched for
  const [walkInName, setWalkInName] = useState<string>();
  const [walkInDeleteOpen, setWalkInDeleteOpen] = useState(false);
  const [walkInInviteOpen, setWalkInInviteOpen] = useState(false);
  const deleteWalkInSeller = useMutation(api.walkInSellers.deleteWalkInSeller);
  const { run: runDelete, busy: isDeletingSeller } = useChange();
  const [acceptAllOpen, setAcceptAllOpen] = useState(false);
  const [editingWalkIn, setEditingWalkIn] = useState<ProductWithStatus | null>(null);
  const [deletingWalkIn, setDeletingWalkIn] = useState<ProductWithStatus | null>(null);
  const deleteWalkInProduct = useMutation(api.walkInSellers.deleteWalkInProduct);
  // Turning down what was not handed in on time: of one seller or of the whole bazaar
  const rejectNotHandedIn = useMutation(api.eventProducts.rejectNotHandedIn);
  const undoRejection = useMutation(api.eventProducts.undoRejection);
  const [rejectScope, setRejectScope] = useState<'event' | 'vendor' | null>(null);
  const { run: runReject, busy: isRejecting } = useChange();
  // Taking the selected seller out of the bazaar, or back in
  const [exclusionMode, setExclusionMode] = useState<ExclusionMode | null>(null);
  // Typing stays instant; filtering thousands of items may lag behind a little
  const deferredSearchTerm = useDeferredValue(localSearchTerm);
  // The search last written to the URL, to tell our own writes from the back button
  const writtenSearchTerm = useRef(urlSearchTerm);
  const searchRef = useRef<HTMLDivElement>(null);
  const lastAutoSwitchedVendorId = useRef<Id<'users'> | null>(null);

  // Queries
  const { isLoading: rolesLoading, canManage, canLead, can } = useEventAccess(eventId);

  const changes = usePendingChanges(eventId);
  const pendingPanel = useRef<HTMLDetailsElement>(null);
  const hasPending = changes.count > 0;
  useEffect(() => {
    const panel = pendingPanel.current;
    if (location.hash !== PENDING_HASH || !panel) return;
    panel.open = true;
    panel.querySelector('summary')?.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'start' });
  }, [location.hash, location.key, hasPending, rolesLoading]);
  const inventory = useQuery(
    api.eventProducts.getProductsForEventManagement,
    canManage ? { eventId } : 'skip'
  ) as ManagedProduct[] | undefined;

  const products = useMemo(() => {
    if (!changes.count) return inventory;
    return inventory?.map((product) => {
      const item = changes.sold.get(product.eventProductId);
      if (item)
        return {
          ...product,
          status: 'sold',
          sold: true,
          pendingPaid: item.paid,
          pendingChange: true,
        };
      if (changes.changed.has(product.eventProductId) || changes.accepted.has(product._id))
        return { ...product, pendingChange: true };
      return product;
    });
  }, [inventory, changes]);

  const vendors = useQuery(api.eventRoles.getVendorsForEvent, canManage ? { eventId } : 'skip') as
    | VendorWithCalculations[]
    | undefined;

  const locationCategories = useQuery(
    api.eventLocationCategories.listForEvent,
    canManage ? { eventId } : 'skip'
  );
  const event = useQuery(api.events.getEvent, { id: eventId });
  const categories = useQuery(api.categories.getAllCategories);
  const payoutChoice = useOptionalQuery(
    api.payouts.getForSeller,
    selectedVendorId && can('payout') && event && resolveEventFeatures(event).bankTransfer
      ? { eventId, sellerId: selectedVendorId }
      : 'skip'
  );
  // The intake works offline from what is on the device
  useOfflinePreparation(eventId, event, canManage);

  useAssignMissingSellerNumbers(eventId, vendors, canManage);

  const vendorNameById = useMemo(() => {
    const map = new Map<Id<'users'>, string>();
    // "17 · Erika Muster": the number helps to sort items back to their seller
    vendors?.forEach((v) =>
      map.set(v._id, v.sellerNumber ? `${v.sellerNumber} · ${v.name ?? '-'}` : (v.name ?? '-'))
    );
    return map;
  }, [vendors]);

  const walkInVendorIds = useMemo(
    () => new Set(vendors?.filter((v) => v.managedByEventId).map((v) => v._id)),
    [vendors]
  );

  const paidVendorIds = useMemo(
    () => new Set(vendors?.filter((v) => v.paid).map((v) => v._id)),
    [vendors]
  );

  const selectedVendor = useMemo(
    () => vendors?.find((v) => v._id === selectedVendorId),
    [vendors, selectedVendorId]
  );

  const vendorProducts = useMemo(
    () => products?.filter((p) => p.vendorId === selectedVendorId) ?? [],
    [products, selectedVendorId]
  );

  // Announced items nobody handed in, of sellers not paid out yet (their settlement is done)
  const notHandedIn = useMemo(
    () => products?.filter((p) => p.status === 'announced' && !paidVendorIds.has(p.vendorId)) ?? [],
    [products, paidVendorIds]
  );
  const rejectTargets =
    rejectScope === 'vendor'
      ? notHandedIn.filter((p) => p.vendorId === selectedVendorId)
      : rejectScope === 'event'
        ? notHandedIn
        : [];
  const rejectSellerCount = new Set(rejectTargets.map((p) => p.vendorId)).size;
  // Turning down is for the time before the bazaar ends; after the drop-off it is the moment
  const { dropoffEnd, pickupEnd } = sellerTimes(event ?? {});
  const now = useNowPassing([event?.startDate, event?.endDate, dropoffEnd, pickupEnd]);
  // Without the right to the sellers' data the backend sends none
  const hasContact =
    !!selectedVendor &&
    [
      selectedVendor.email,
      selectedVendor.contactEmail,
      selectedVendor.phone,
      selectedVendor.street,
      selectedVendor.city,
    ].some(Boolean);
  const canReject = can('intake') && !!event && event.endDate >= now;
  const dropoffOver = dropoffEnd !== undefined && dropoffEnd < now;
  const canRejectAll = !selectedVendor && canReject && notHandedIn.length > 0;
  // After the drop-off a notice asks for it; before, the button waits in the header menu
  const showRejectNotice = canRejectAll && dropoffOver;
  // After the bazaar: what is left goes back to the sellers, at night by the cron or here
  // at once from the "…" menu (#305)
  const leftovers = useMemo(
    () => leftoversOf(products, (id) => paidVendorIds.has(id), event?.endDate, now),
    [products, paidVendorIds, event?.endDate, now]
  );
  const canReturnLeftovers = !selectedVendor && can('return') && leftovers.length > 0;
  const [leftoversAction, setLeftoversAction] = useState<LeftoversAction | null>(null);
  // The same for the one seller at the table, on their card (#468)
  const sellerLeftovers = useMemo(
    () => (can('return') ? leftovers.filter((p) => p.vendorId === selectedVendorId) : []),
    [can, leftovers, selectedVendorId]
  );
  // Asked before items are taken in days before the drop-off (#490)
  const early = earlyIntake(event, now);
  const earlyText = useEarlyIntakeText();
  // Those released as a donation stay: a person confirms them (#423)
  const donations = useMemo(
    () => products?.filter((p) => awaitsDonation(p, event?.endDate, now)) ?? [],
    [products, event?.endDate, now]
  );
  const canDonateAll = !selectedVendor && can('return') && donations.length > 0 && !disconnected;
  const setReleased = useMutation(api.donations.setReleased);
  const setMissing = useMutation(api.eventProducts.setMissing);
  // Organizer only, like helpers; sellers without an account belong to the bazaar anyway
  const canExclude =
    canLead &&
    !!selectedVendor &&
    !selectedVendor.managedByEventId &&
    !helpsOnly(selectedVendor) &&
    event?.organizerId !== selectedVendor._id;

  // Appointing helpers and their rights: organizer only, sellers with an account
  const canManageHelper =
    canLead &&
    !!selectedVendor &&
    !selectedVendor.managedByEventId &&
    event?.organizerId !== selectedVendor._id;
  // Their details, which nobody else can correct (#473)
  const canEditWalkIn =
    can('intake') &&
    selectedVendor?.managedByEventId === eventId &&
    !selectedVendor.paid &&
    !!event &&
    event.endDate >= now &&
    // Without the right to the sellers' data they are only known until the first acceptance
    (can('sellerData') || selectedVendor.detailsRecorded === false);
  // Created twice or by mistake; what the bazaar took in stays
  const canDeleteWalkIn =
    can('intake') &&
    selectedVendor?.managedByEventId === eventId &&
    !selectedVendor.paid &&
    !!event &&
    event.endDate >= now;
  const canInviteWalkIn =
    canLead && selectedVendor?.managedByEventId === eventId && !!event && event.endDate >= now;
  const [helperAction, setHelperAction] = useState<HelperAction | null>(null);
  // The fee group by hand: organizer only, chosen in the "…" menu like the helper rights
  const canChooseFeeGroup =
    canLead &&
    !!selectedVendor &&
    !selectedVendor.paid &&
    !!event?.features?.feeGroups?.some((group) => group.assignment !== 'shifts');

  const stats = useMemo(() => {
    const announced = vendorProducts.filter((p) => p.status === 'announced').length;
    const available = vendorProducts.filter((p) => p.status === 'available').length;
    const sold = vendorProducts.filter((p) => p.status === 'sold').length;
    const returned = vendorProducts.filter((p) => p.status === 'returned').length;
    const rejected = vendorProducts.filter((p) => p.status === 'rejected').length;
    const donated = vendorProducts.filter((p) => p.status === 'donated').length;
    return { announced, available, sold, returned, rejected, donated };
  }, [vendorProducts]);

  const handedIn = stats.available + stats.sold + stats.returned + stats.donated;

  const announcedItems = useMemo(
    () => vendorProducts.filter((p) => p.status === 'announced'),
    [vendorProducts]
  );

  // Auto-switch to payout mode if all products are already accepted upon vendor selection
  useEffect(() => {
    if (selectedVendorId && selectedVendorId !== lastAutoSwitchedVendorId.current) {
      // Only switch if we have products and none are announced (offen)
      const hasProducts = stats.announced + stats.available + stats.sold + stats.returned > 0;
      // The seller details link to the settlement right away
      if (openSettlement || (hasProducts && stats.announced === 0)) {
        setSellerMode('payout');
      } else {
        setSellerMode('acceptance');
      }
      lastAutoSwitchedVendorId.current = selectedVendorId;
    }
  }, [
    selectedVendorId,
    openSettlement,
    stats.announced,
    stats.available,
    stats.sold,
    stats.returned,
  ]);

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
      { replace: true }
    );
  };

  const setActiveTab = (tab: ProductManagementTab) =>
    updateParams({
      tab,
      returned: tab === 'returned' ? (searchParams.get('returned') ?? null) : null,
    });
  const setSearchTerm = (q: string) => updateParams({ q, vendor: null, mode: null });
  const setSelectedVendorId = (vendorId: Id<'users'> | null) =>
    updateParams({ vendor: vendorId, q: null, mode: null });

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
    const timer = setTimeout(() => {
      writtenSearchTerm.current = localSearchTerm;
      setSearchTerm(localSearchTerm);
    }, URL_SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localSearchTerm]);

  // Mutations
  const settleVendor = useMutation(api.eventSeller.settleVendor);
  const unmarkVendorPayoutReceived = useMutation(api.eventSeller.unmarkVendorPayoutReceived);

  const vendorSuggestions = useMemo(() => {
    if (!vendors || selectedVendorId) return [];
    // Who only helps has no items to find
    return matchingVendors(
      deferredSearchTerm,
      vendors.filter((vendor) => !helpsOnly(vendor))
    );
  }, [vendors, deferredSearchTerm, selectedVendorId]);

  // Handle initial filter from navigation state (processed only once)
  useEffect(() => {
    if (location.state?.productId) {
      const pId = location.state.productId;
      setLocalSearchTerm(pId);
      updateParams({ q: pId, vendor: null, tab: 'all' });
      navigate(location.pathname + location.search, { replace: true, state: {} });
    } else if (location.state?.vendorId) {
      const vId = location.state.vendorId;
      setLocalSearchTerm('');
      updateParams({ vendor: vId, q: '', tab: 'all' });
      navigate(location.pathname + location.search, { replace: true, state: {} });
    } else if (location.state?.addItem) {
      setWalkInProductOpen(true);
      navigate(location.pathname + location.search, { replace: true, state: {} });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, navigate, location.pathname]);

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

  const vendorById = useMemo(() => new Map(vendors?.map((v) => [v._id, v])), [vendors]);

  const filteredProducts = useMemo(() => {
    if (!products) return [];
    if (selectedVendorId) return products.filter((p) => p.vendorId === selectedVendorId);
    return products.filter(productMatcher(deferredSearchTerm, vendorById));
  }, [products, deferredSearchTerm, selectedVendorId, vendorById]);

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
    !selectedVendorId &&
    !!vendors &&
    !!products &&
    deferredSearchTerm === localSearchTerm &&
    // A name, not a seller number or a scanned code
    /^[^\d]{2,}$/u.test(newSellerName) &&
    vendorSuggestions.length === 0 &&
    filteredProducts.length === 0;

  const handleDeleteSeller = async () => {
    if (!selectedVendor) return;
    const { _id: sellerId, name } = selectedVendor;
    await runDelete(async () => {
      await deleteWalkInSeller({ eventId, sellerId });
      setWalkInDeleteOpen(false);
      setSelectedVendorId(null);
      toast.success(t('walkIn.sellerDeleted', { name }));
    });
  };

  const handleBulkAccept = async () => {
    if (!selectedVendorId) return;
    await runBulk(async () => {
      const { queued } = await intake.run(
        {
          name: 'eventProducts.markAllVendorProductsAvailable',
          args: {
            eventId,
            vendorId: selectedVendorId,
            // Those the question named: what the seller announces meanwhile was not handed in
            seenProductIds: announcedItems.map((p) => p._id),
          },
        },
        selectedVendor?.name ?? ''
      );
      toast.success(
        queued
          ? t('products.offline.saved')
          : t('products.allAcceptedCount', { count: announcedItems.length })
      );
      setAcceptAllOpen(false);
    });
  };

  const handleSettle = async (donatedProductIds: string[]) => {
    if (!selectedVendorId) return;
    await runBulk(async () => {
      await settleVendor({
        eventId,
        vendorUserId: selectedVendorId,
        // Older backends do not know it
        ...(donatedProductIds.length > 0 && {
          donatedProductIds: donatedProductIds as Id<'products'>[],
        }),
      });
      toast.success(t('products.settled'));
    });
  };

  const handleUndoSettlement = async (restoreItems: boolean) => {
    if (!selectedVendorId) return;
    await runBulk(async () => {
      const { restored } = await unmarkVendorPayoutReceived({
        eventId,
        vendorUserId: selectedVendorId,
        ...(restoreItems ? { restoreItems } : {}),
      });
      toast.success(
        restored > 0
          ? t('products.unsettledRestored', { count: restored })
          : t('products.unsettled')
      );
    });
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
    () => products?.find((p) => p.eventProductId === activeAction?.eventProductId),
    [products, activeAction]
  );

  const triggerConfirm = (
    type: InventoryActionType,
    eventProductId: Id<'eventProducts'>,
    productTitle: string,
    price: number,
    discountPercent?: number
  ) => {
    const product = products?.find((p) => p.eventProductId === eventProductId);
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

  const handleRejectNotHandedIn = async (e: React.MouseEvent) => {
    // Open while saving, so a double click does not ask twice
    e.preventDefault();
    if (rejectTargets.length === 0) return;
    await runReject(async () => {
      const { rejectedCount } = await rejectNotHandedIn({
        eventId,
        vendorId: rejectScope === 'vendor' ? (selectedVendorId ?? undefined) : undefined,
        productIds: rejectTargets.map((p) => p._id),
      });
      toast.success(t('products.notHandedInRejected', { count: rejectedCount }));
      setRejectScope(null);
    });
  };

  const handleUndoRejection = async (product: ProductWithStatus) => {
    try {
      await undoRejection({ eventProductId: product.eventProductId });
      toast.success(t('products.rejectionUndone', { title: product.title }));
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    }
  };

  const handleSetMissing = async (product: ManagedProduct, missing: boolean) => {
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
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {t('products.title')}
          </h1>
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
                value={
                  selectedVendorId
                    ? vendorNameById.get(selectedVendorId) || ''
                    : (searchedItem?.title ?? localSearchTerm)
                }
                onChange={(e) => {
                  if (selectedVendorId) setSelectedVendorId(null);
                  setLocalSearchTerm(e.target.value);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
              />
              {(localSearchTerm || selectedVendorId) && (
                <button
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={t('products.clearSearch')}
                  onClick={() => {
                    writtenSearchTerm.current = '';
                    setLocalSearchTerm('');
                    setSelectedVendorId(null);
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
                    onClick={() => {
                      setSelectedVendorId(v._id);
                      setShowSuggestions(false);
                    }}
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
                <DropdownMenuItem disabled={disconnected} onSelect={() => setRejectScope('event')}>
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

      {/* About all items: out of the way while one seller is served */}
      {event && !selectedVendor && !disconnected && (
        <ItemRegistrationPanel event={event} canSwitch={canLead} />
      )}

      {/* Seller Management Card */}
      {selectedVendor && selectedVendor.managedByEventId === eventId && (
        <WalkInProductDialog
          eventId={eventId}
          sellerId={selectedVendor._id}
          sellerName={selectedVendor.name ?? t('products.seller')}
          seller={selectedVendor}
          withContact={can('sellerData')}
          open={walkInProductOpen}
          onOpenChange={setWalkInProductOpen}
        />
      )}
      {selectedVendor && selectedVendor.managedByEventId === eventId && (
        <WalkInImportDialog
          eventId={eventId}
          sellerId={selectedVendor._id}
          sellerName={selectedVendor.name ?? t('products.seller')}
          open={walkInImportOpen}
          onOpenChange={setWalkInImportOpen}
        />
      )}

      {selectedVendor && (
        <div className="bg-card border-2 border-primary/20 rounded-xl p-4 md:p-6 shadow-md animate-in fade-in slide-in-from-top-4">
          <div className="flex flex-col lg:flex-row justify-between gap-4 mb-4">
            <div className="flex items-center gap-4">
              <div className="h-12 w-12 md:h-16 md:w-16 bg-primary/10 rounded-full flex items-center justify-center text-primary">
                <UserCircle className="h-8 w-8 md:h-10 md:w-10" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl md:text-2xl font-bold leading-tight truncate">
                    {selectedVendor.name}
                  </h2>
                  <SellerNumberBadge number={selectedVendor.sellerNumber} />
                  {selectedVendor.managedByEventId && <WalkInBadge />}
                  {selectedVendor.excluded && <ExcludedBadge exclusion={selectedVendor.excluded} />}
                  <FeeGroupBadge group={selectedVendor.feeGroup} />
                </div>
                {hasContact && (
                  <button
                    onClick={() => setIsContactExpanded(!isContactExpanded)}
                    className="flex items-center gap-1 text-xs text-primary font-medium mt-1 hover:underline"
                  >
                    {isContactExpanded ? (
                      <ChevronUp className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                    {isContactExpanded ? t('products.hideDetails') : t('products.showContact')}
                  </button>
                )}
              </div>
            </div>

            {/* The same in both tabs: switching them changes only what is below */}
            <div className="flex flex-wrap items-center gap-2 lg:items-start">
              {selectedVendor.paid && (
                <Badge
                  variant="secondary"
                  className="h-9 px-3 text-xs font-semibold gap-1.5 whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> {t('products.settledBadge')}
                </Badge>
              )}
              <SellerPrintMenu
                eventId={eventId}
                event={event}
                seller={selectedVendor}
                items={vendorProducts}
                vendors={vendors}
              />
              {(canEditWalkIn ||
                canDeleteWalkIn ||
                canInviteWalkIn ||
                canChooseFeeGroup ||
                canManageHelper ||
                (canExclude && !selectedVendor.excluded)) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label={t('sellers.moreFor', { name: selectedVendor.name })}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-w-xs">
                    {canEditWalkIn && (
                      <DropdownMenuItem
                        disabled={disconnected}
                        onSelect={() => setWalkInDetailsOpen(true)}
                      >
                        <Pencil /> {t('walkIn.edit')}
                      </DropdownMenuItem>
                    )}
                    {canInviteWalkIn && (
                      <DropdownMenuItem
                        disabled={disconnected}
                        onSelect={() => setWalkInInviteOpen(true)}
                      >
                        <Mail /> {t('walkIn.invite')}
                      </DropdownMenuItem>
                    )}
                    {canChooseFeeGroup && (
                      <FeeGroupSubMenu
                        eventId={eventId}
                        vendor={selectedVendor}
                        groups={event?.features?.feeGroups ?? []}
                      />
                    )}
                    {canManageHelper && selectedVendor.ownPermissions && (
                      <DropdownMenuItem
                        onSelect={() => setHelperAction({ mode: 'edit', vendor: selectedVendor })}
                      >
                        <SlidersHorizontal /> {t('sellers.editPermissions')}
                      </DropdownMenuItem>
                    )}
                    {canManageHelper &&
                      !selectedVendor.ownPermissions &&
                      !selectedVendor.excluded && (
                        <DropdownMenuItem
                          onSelect={() => setHelperAction({ mode: 'add', vendor: selectedVendor })}
                        >
                          <ShieldCheck /> {t('sellers.appointHelper')}
                        </DropdownMenuItem>
                      )}
                    {canDeleteWalkIn && (
                      <>
                        <DropdownMenuSeparator className="first:hidden" />
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={disconnected || handedIn > 0}
                          onSelect={() => setWalkInDeleteOpen(true)}
                        >
                          <Trash2 />
                          <span className="flex flex-col">
                            {t('walkIn.delete')}
                            {handedIn > 0 && (
                              <span className="text-xs text-muted-foreground">
                                {t('walkIn.deleteHasItems')}
                              </span>
                            )}
                          </span>
                        </DropdownMenuItem>
                      </>
                    )}
                    {canExclude && !selectedVendor.excluded && (
                      <>
                        {(canManageHelper || canChooseFeeGroup) && <DropdownMenuSeparator />}
                        {/* Announced items would be lost: the team rejects them first */}
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={!event || event.endDate < now || stats.announced > 0}
                          onSelect={() => setExclusionMode('exclude')}
                        >
                          <Ban />
                          <span className="flex flex-col">
                            {t('sellers.exclude')}
                            {stats.announced > 0 && (
                              <span className="text-xs text-muted-foreground">
                                {t('sellers.excludeHasItems', { count: stats.announced })}
                              </span>
                            )}
                          </span>
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>

          {selectedVendor.excluded && (
            <div className="mb-4 flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm sm:flex-row sm:items-center">
              <div className="flex flex-1 items-start gap-2">
                <Ban className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                <div className="space-y-1">
                  <p>
                    {t('products.excludedNotice', {
                      time: formatDateTimeDE(selectedVendor.excluded.excludedAt),
                    })}
                  </p>
                  {selectedVendor.excluded.reason && (
                    <p className="text-muted-foreground">
                      {t('participation.reasonQuoted', { reason: selectedVendor.excluded.reason })}
                    </p>
                  )}
                </div>
              </div>
              {canExclude && (
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0 gap-2 self-start bg-background sm:self-auto"
                  onClick={() => setExclusionMode('readmit')}
                >
                  <UserCheck className="h-4 w-4" /> {t('sellers.readmit')}
                </Button>
              )}
            </div>
          )}

          <SellerNoteLines eventId={eventId} sellerId={selectedVendor._id} className="mb-4" />

          {/* Collapsible Contact Info */}
          {isContactExpanded && hasContact && (
            <div className="mb-6 p-4 bg-muted/40 rounded-lg space-y-4 animate-in slide-in-from-top-2">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="text-xs uppercase font-bold text-muted-foreground tracking-wider">
                    {t('products.contact')}
                  </div>
                  <div className="flex flex-col gap-2">
                    {(selectedVendor.email ?? selectedVendor.contactEmail) && (
                      <a
                        href={`mailto:${selectedVendor.email ?? selectedVendor.contactEmail}`}
                        className="flex items-center gap-2 text-sm text-primary hover:underline transition-colors w-fit"
                      >
                        <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="truncate">
                          {selectedVendor.email ?? selectedVendor.contactEmail}
                        </span>
                      </a>
                    )}
                    {selectedVendor.phone && (
                      <a
                        href={`tel:${selectedVendor.phone}`}
                        className="flex items-center gap-2 text-sm text-primary hover:underline transition-colors w-fit"
                      >
                        <Phone className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span>{selectedVendor.phone}</span>
                      </a>
                    )}
                  </div>
                </div>

                {(selectedVendor.street || selectedVendor.city) && (
                  <div className="space-y-2 border-t md:border-t-0 md:border-l md:pl-4 pt-4 md:pt-0 border-muted-foreground/20">
                    <div className="text-xs uppercase font-bold text-muted-foreground tracking-wider">
                      {t('products.address')}
                    </div>
                    <div className="flex items-start gap-2 text-sm text-muted-foreground">
                      <MapPin className="h-4 w-4 shrink-0 mt-0.5" />
                      <div className="flex flex-col">
                        {selectedVendor.street && <span>{selectedVendor.street}</span>}
                        {(selectedVendor.zipCode || selectedVendor.city) && (
                          <span>
                            {selectedVendor.zipCode} {selectedVendor.city}
                          </span>
                        )}
                        {selectedVendor.country && (
                          <span className="text-xs uppercase">
                            {countryName(selectedVendor.country)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* After the bazaar: what the seller at the table gets back, in both tabs (#468) */}
          {sellerLeftovers.length > 0 && (
            <Notice
              icon={HandHelping}
              className="mb-4"
              title={t('products.sellerLeftovers', { count: sellerLeftovers.length })}
              data-testid="seller-leftovers"
              action={
                <Button
                  className="gap-2"
                  disabled={disconnected}
                  onClick={() => setLeftoversAction('return')}
                >
                  <HandHelping className="h-4 w-4" /> {t('products.returnAllOfSeller')}
                </Button>
              }
            >
              {sellerLeftovers.some((p) => p.missing) &&
                t('missing.count', { count: sellerLeftovers.filter((p) => p.missing).length })}
            </Notice>
          )}

          <Tabs
            value={sellerMode}
            onValueChange={(v) => setSellerMode(v as 'acceptance' | 'payout')}
            className="w-full"
          >
            {/* Settling is up to whom the organizer allows it */}
            {can('payout') && (
              <TabsList className="grid w-full grid-cols-2 mb-4 h-10 md:h-12">
                <TabsTrigger value="acceptance" className="gap-2 text-sm md:text-base px-2">
                  <CheckCircle2 className="h-4 w-4 md:h-5 md:w-5" /> {t('products.acceptance')}
                </TabsTrigger>
                <TabsTrigger value="payout" className="gap-2 text-sm md:text-base px-2">
                  <DollarSign className="h-4 w-4 md:h-5 md:w-5" /> {t('products.settlement')}
                </TabsTrigger>
              </TabsList>
            )}

            {(sellerMode === 'acceptance' || !can('payout')) && (
              <div className="space-y-4">
                {/* Fixed seller data: compare with the ID card before the first intake */}
                {selectedVendor.detailsRecorded === false && (
                  <SellerIdCheck
                    eventId={eventId}
                    seller={selectedVendor}
                    withContact={can('sellerData')}
                  />
                )}
                {/* A self-declared fee group: confirm or remove it before the intake */}
                <FeeGroupCheck
                  eventId={eventId}
                  seller={selectedVendor}
                  groups={event?.features?.feeGroups ?? []}
                />
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    {selectedVendor.sortCode !== undefined && (
                      <SortMarkBadge code={selectedVendor.sortCode} className="h-9" />
                    )}
                    <div>
                      <p className="font-semibold">
                        {t('products.itemCount', { count: vendorProducts.length })}
                      </p>
                      {vendorProducts.length > 0 && (
                        <p className="text-sm text-muted-foreground">
                          {[
                            [stats.announced, t('products.countOpen', { count: stats.announced })],
                            [
                              stats.available,
                              t('products.countAccepted', { count: stats.available }),
                            ],
                            [stats.sold, t('products.countSold', { count: stats.sold })],
                            [
                              stats.returned,
                              t('products.countReturned', { count: stats.returned }),
                            ],
                            [
                              stats.donated,
                              t('team.count', { ns: 'leftovers', count: stats.donated }),
                            ],
                            [
                              stats.rejected,
                              t('products.countRejected', { count: stats.rejected }),
                            ],
                          ]
                            .filter(([count]) => count !== 0)
                            .map(([, label]) => label)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                  </div>
                  {can('intake') && (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      {selectedVendor.managedByEventId === eventId && !selectedVendor.paid && (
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
                            <DropdownMenuItem
                              disabled={disconnected}
                              onSelect={() => setWalkInProductOpen(true)}
                            >
                              <Package /> {t('products.addItem')}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              disabled={disconnected}
                              onSelect={() => setWalkInImportOpen(true)}
                            >
                              <FileUp /> {t('walkIn.import.button')}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                      {canReject && stats.announced > 0 && !selectedVendor.paid && (
                        <Button
                          variant="outline"
                          className="h-11 gap-2"
                          disabled={isBulkSubmitting || disconnected}
                          onClick={() => setRejectScope('vendor')}
                        >
                          <PackageX className="h-4 w-4" /> {t('products.rejectNotHandedIn')}
                        </Button>
                      )}
                      <Button
                        className="h-11 gap-2 px-6 text-base shadow-lg"
                        disabled={
                          stats.announced === 0 ||
                          isBulkSubmitting ||
                          !!selectedVendor?.paid ||
                          // The fee group is checked first (FeeGroupCheck above)
                          !!selectedVendor?.feeGroup?.pending ||
                          // And the address of a seller without an account added
                          lacksAddress(selectedVendor) ||
                          intake.blocked
                        }
                        onClick={() => setAcceptAllOpen(true)}
                      >
                        <CheckCircle2 className="h-5 w-5" /> {t('products.acceptAll')}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {sellerMode === 'payout' && can('payout') && (
              <div className="space-y-4">
                {payoutChoice && !selectedVendor.paid && (
                  <SellerPayoutChoice
                    eventId={eventId}
                    sellerId={selectedVendor._id}
                    name={selectedVendor.name ?? t('settle.seller')}
                    choice={payoutChoice}
                  />
                )}
                <VendorSettlement
                  payoutMethod={payoutChoice?.method}
                  vendor={selectedVendor}
                  // The seller's fee group may have its own commission (#302); paid out: as settled
                  commissionPercent={selectedVendor.commissionPercent}
                  itemsToReturn={vendorProducts.filter((p) => p.status === 'available')}
                  soldCount={stats.sold}
                  returnedCount={stats.returned}
                  donatedCount={stats.donated}
                  notHandedInCount={stats.announced}
                  isSubmitting={isBulkSubmitting}
                  disconnected={disconnected}
                  onSettle={handleSettle}
                  onUndo={handleUndoSettlement}
                  runningUntil={
                    event && event.startDate <= now && event.endDate > now
                      ? event.endDate
                      : undefined
                  }
                  restorableCount={
                    can('return') ? vendorProducts.filter((p) => p.returnedBySettlement).length : 0
                  }
                />
              </div>
            )}
          </Tabs>
        </div>
      )}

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
              onClick={() => setRejectScope('event')}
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

      {!selectedVendor && setupFilter && (
        <SetupFilterBar
          eventId={eventId}
          filter={setupFilter}
          categories={categories}
          onClear={() =>
            updateParams(Object.fromEntries(SETUP_PARAMS.map((param) => [param, null])))
          }
        />
      )}

      <ProductManagementList
        products={
          setupFilter && !selectedVendor
            ? setupItems(filteredProducts, setupFilter, categories)
            : filteredProducts
        }
        resolveVendorName={(id) => vendorNameById.get(id) ?? '-'}
        isWalkInVendor={(id) => walkInVendorIds.has(id)}
        isVendorPaid={(id) => paidVendorIds.has(id)}
        isSubmitting={isSubmitting}
        intakeBlocked={intake.blocked}
        disconnected={disconnected}
        onSetMissing={(product, missing) => void handleSetMissing(product, missing)}
        donationPurpose={event ? resolveEventFeatures(event).donationPurpose : undefined}
        onPrintDonations={(items) =>
          event &&
          void downloadDonationList(event, items).catch((error) =>
            toast.error(getUserFacingErrorMessage(error))
          )
        }
        isUndoInventoryActionsEnabled={isUndoInventoryActionsEnabled}
        can={can}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onTriggerConfirm={triggerConfirm}
        onAddToCheckout={(product) => {
          addToCachedCart(eventId, product._id);
          navigate(`/events/view/${eventId}/checkout`, {
            state: { fromProducts: location.pathname + location.search },
          });
        }}
        onNavigateToProduct={(id) => navigate(`/products/view/${id}`, { state: { eventId } })}
        onShowReceipt={(id) => navigate(`/events/view/${eventId}/receipts?item=${id}`)}
        onSelectVendor={setSelectedVendorId}
        onEditWalkInProduct={setEditingWalkIn}
        onDeleteWalkInProduct={setDeletingWalkIn}
        onUndoRejection={(product) => void handleUndoRejection(product)}
        awaitsDonation={(product) => !disconnected && awaitsDonation(product, event?.endDate, now)}
        onReleaseDonation={
          event && resolveEventFeatures(event).donations && !disconnected
            ? (product) => void handleReleaseDonation(product)
            : undefined
        }
        filterKey={`${deferredSearchTerm}|${selectedVendorId ?? ''}|${JSON.stringify(setupFilter)}`}
        autoReturnedOnly={autoReturnedOnly}
        onAutoReturnedOnlyChange={(only) => updateParams({ returned: only ? 'auto' : null })}
      />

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

      <ConfirmDialog
        open={acceptAllOpen}
        onOpenChange={(open) => !isBulkSubmitting && setAcceptAllOpen(open)}
        title={t('products.acceptAllTitle', {
          count: announcedItems.length,
          name: selectedVendor?.name ?? t('products.seller'),
        })}
        description={t('products.acceptAllText')}
        confirmLabel={t('products.acceptAllConfirm', { count: announcedItems.length })}
        loading={isBulkSubmitting}
        disabled={announcedItems.length === 0 || intake.blocked}
        onConfirm={(e) => {
          // Open while saving, so a double click does not ask twice
          e.preventDefault();
          void handleBulkAccept();
        }}
      >
        {intake.blocked && <IntakeOfflineNotice />}
        {early && (
          <Notice variant="warning" title={t('early.titleMany')}>
            {earlyText(early)}
          </Notice>
        )}
        <ul className="space-y-1 text-sm text-muted-foreground">
          {announcedItems.slice(0, MAX_LISTED_ITEMS).map((item) => (
            <li key={item._id} className="truncate">
              {item.title}
            </li>
          ))}
          {announcedItems.length > MAX_LISTED_ITEMS && (
            <li>{t('settle.more', { count: announcedItems.length - MAX_LISTED_ITEMS })}</li>
          )}
        </ul>
      </ConfirmDialog>

      {canEditWalkIn && (
        <WalkInSellerDialog
          eventId={eventId}
          seller={selectedVendor}
          withContact={can('sellerData')}
          open={walkInDetailsOpen}
          onOpenChange={setWalkInDetailsOpen}
        />
      )}

      <WalkInSellerDialog
        eventId={eventId}
        vendors={vendors}
        initialName={walkInName}
        open={walkInName !== undefined}
        onOpenChange={(open) => !open && setWalkInName(undefined)}
        onCreated={(sellerId) => {
          setSelectedVendorId(sellerId);
          setWalkInProductOpen(true);
        }}
        onOpenSeller={setSelectedVendorId}
      />

      {selectedVendor && canInviteWalkIn && (
        <InviteDialog
          key={`invite-${selectedVendor._id}`}
          eventId={eventId}
          vendors={vendors ?? []}
          walkIn={selectedVendor}
          open={walkInInviteOpen}
          onOpenChange={setWalkInInviteOpen}
        />
      )}

      <ConfirmDialog
        open={walkInDeleteOpen}
        onOpenChange={(open) => !isDeletingSeller && setWalkInDeleteOpen(open)}
        title={t('walkIn.deleteSellerTitle', { name: selectedVendor?.name })}
        description={t('walkIn.deleteSellerText')}
        confirmLabel={t('walkIn.delete')}
        destructive
        loading={isDeletingSeller}
        onConfirm={(e) => {
          // Open while deleting, so a double click does not ask twice
          e.preventDefault();
          void handleDeleteSeller();
        }}
      />

      <ConfirmDialog
        open={!!rejectScope}
        onOpenChange={(open) => !open && !isRejecting && setRejectScope(null)}
        title={t('products.rejectTitle', { count: rejectTargets.length })}
        description={t('products.rejectText')}
        confirmLabel={t('products.rejectConfirm')}
        destructive
        loading={isRejecting}
        disabled={rejectTargets.length === 0}
        onConfirm={handleRejectNotHandedIn}
      >
        <p className="text-sm text-muted-foreground">
          {t('products.rejectMail', { count: rejectSellerCount })} {t('products.rejectUndoHint')}
        </p>
      </ConfirmDialog>

      <LeftoversDialog
        eventId={eventId}
        action={leftoversAction}
        items={
          leftoversAction === 'donate' ? donations : selectedVendor ? sellerLeftovers : leftovers
        }
        undoEnabled={isUndoInventoryActionsEnabled}
        sellerName={selectedVendor && (selectedVendor.name ?? t('products.seller'))}
        purpose={event ? resolveEventFeatures(event).donationPurpose : undefined}
        onClose={() => setLeftoversAction(null)}
      />

      <HelperRoleDialog eventId={eventId} action={helperAction} onActionChange={setHelperAction} />

      {selectedVendor && (
        <ExclusionDialog
          key={selectedVendor._id}
          eventId={eventId}
          seller={selectedVendor}
          mode={exclusionMode}
          onOpenChange={(open) => !open && setExclusionMode(null)}
        />
      )}

      <TeamScanner eventId={eventId} open={isScannerOpen} onOpenChange={setIsScannerOpen} />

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
          activeProduct && vendorById.get(activeProduct.vendorId)?.detailsRecorded === false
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
          vendorName={activeAction.vendorId ? vendorNameById.get(activeAction.vendorId) : undefined}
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
    </div>
  );
}
