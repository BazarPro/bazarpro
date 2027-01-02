import { Skeleton } from '../../../../components/ui/skeleton';
import { Notice } from '../../../../components/ui/notice';
import { LabelPrintDialog } from '../../../../components/products/LabelPrintDialog';
import { PrintDialog, type Print } from '../../../../components/print/PrintDialog';
import { clashingSortCodes } from '../../../../shared/sortCode';
import { PageSkeleton } from '../../../../components/ui/loading';
import { PageHeader } from '../../../../components/ui/page-header';
import { SearchInput } from '../../../../components/ui/search-input';
import { NativeSelect } from '../../../../components/ui/native-select';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNowPassing } from '../../../../hooks/useNowPassing';
import { sellerPath } from '../../../../lib/sellerPath';
import {
  matchesWork,
  sellerWork,
  WORK_FILTERS,
  workTimes,
  type WorkFilter,
} from '../../../../lib/sellerWork';
import { WalkInBadge } from '../../../../components/walkIn/WalkInBadge';
import { SellerNumberBadge } from '../../../../components/sellers/SellerNumberBadge';
import { FeeGroupBadge } from '../../../../components/sellers/FeeGroupBadge';
import { useAssignMissingSellerNumbers } from '../../../../hooks/useAssignMissingSellerNumbers';
import { useOptionalQuery, useQuery } from '../../../../lib/api/react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../../../lib/api/functions';
import type { Id } from '../../../../lib/api/types';
import { Badge } from '../../../../components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../components/ui/table';
import {
  ListChecks,
  History,
  Mail,
  Phone,
  ChevronRight,
  UserPlus,
  ShieldCheck,
  Crown,
  Megaphone,
  Landmark,
  ChevronDown,
  ListOrdered,
  Package,
  Printer,
  Share2,
  Tags,
  BadgePercent,
  ScanLine,
  StickyNote,
  ArrowRight,
} from 'lucide-react';
import { cn, formatPrice } from '../../../../lib/utils';
import type { VendorWithCalculations } from '../../../../lib/api/types';
import { Tabs, TabsList, TabsTrigger } from '../../../../components/ui/tabs';
import { Button } from '../../../../components/ui/button';
import { headcount } from '../../../../lib/headcount';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu';
import { useShareEvent } from '../../../../hooks/useShareEvent';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { WalkInSellerDialog } from '../../../../components/walkIn/WalkInSellerDialog';
import { BroadcastDialog } from '../../../../components/broadcasts/BroadcastDialog';
import { BroadcastList } from '../../../../components/broadcasts/BroadcastList';
import { HelperPickerDialog } from '../../../../components/helpers/HelperPickerDialog';
import {
  HelperRoleDialog,
  type HelperAction,
} from '../../../../components/helpers/HelperRoleDialog';
import { HelperRoles } from '../../../../components/helpers/HelperRoles';
import { helpsOnly, rightsOf } from '../../../../components/helpers/volunteerNames';
import { InviteDialog } from '../../../../components/invitations/InviteDialog';
import { OpenInvitations } from '../../../../components/invitations/OpenInvitations';
import { ExcludedBadge } from '../../../../components/participation/ExcludedBadge';
import { RegistrationPanel } from '../../../../components/participation/RegistrationPanel';
import { useTranslation } from 'react-i18next';
import { ApplicationsBar } from '../../../../components/applications/ApplicationsBar';
import { RegularsBar } from '../../../../components/regulars/RegularsBar';
import { SellersWithoutItems } from '../../../../components/sellers/SellersWithoutItems';
import { SellerInitials } from '../../../../components/sellers/SellerInitials';
import { intakeStart } from '../../../../lib/intakeTime';
import { SellerWorkBadges } from '../../../../components/sellers/SellerWorkBadges';
import { SellerSelectionBar } from '../../../../components/sellers/SellerSelectionBar';
import { FeeGroupAssignDialog } from '../../../../components/sellers/FeeGroupAssignDialog';
import { TeamScanner } from '../../../../components/scanner/LazyTeamScanner';
import { Checkbox } from '../../../../components/ui/checkbox';
import {
  HELPER_PERMISSIONS,
  type BroadcastAudience,
  type HelperPermission,
} from '../../../../shared/constants';

const NO_LABELS: Id<'products'>[] = [];

const SELLER_FILTERS = [
  'all',
  ...WORK_FILTERS,
  'helpers',
  'withoutItems',
  'withoutPrinter',
] as const;
type SellerFilter = (typeof SELLER_FILTERS)[number];

/** Filters that only show while somebody is in them: not every bazaar has these */
const RARE: readonly SellerFilter[] = ['fee', 'transfer', 'withoutItems', 'withoutPrinter'];

/** Names from before the filters said what is open; links in mails and bookmarks have them */
const OLD_FILTERS: Record<string, SellerFilter> = { open: 'payout', paid: 'done' };

const isFilter = (value: string | null): value is SellerFilter =>
  (SELLER_FILTERS as readonly (string | null)[]).includes(value);

/** The seller opened last: coming back, the list stands where it was */
const LAST_SELLER = 'sellers.last';

/** All sellers, those without a group, or the id of one fee group */
type GroupFilter = 'all' | 'none' | (string & {});

/** All helpers, those with one right in the app, or those with one task of the volunteer plan */
type RoleFilter = 'all' | `right:${HelperPermission}` | `task:${string}`;

export function SellerManagementPage() {
  const { t } = useTranslation('organizer');
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();
  // In the address: the way back from a seller leads to the same list
  const [params, setParams] = useSearchParams();
  const update = (key: string, value: string | null) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true, state: { keepScroll: true } }
    );
  const linked = params.get('filter');
  const wanted = OLD_FILTERS[linked ?? ''] ?? linked;
  const activeFilter: SellerFilter = isFilter(wanted) ? wanted : 'all';
  const setActiveFilter = (filter: SellerFilter) =>
    update('filter', filter === 'all' ? null : filter);
  const searchTerm = params.get('q') ?? '';
  const setSearchTerm = (term: string) => update('q', term || null);
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('all');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [walkInDialogOpen, setWalkInDialogOpen] = useState(false);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastAudience, setBroadcastAudience] = useState<BroadcastAudience>('all');
  const [helperPickerOpen, setHelperPickerOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [printing, setPrinting] = useState<Print | null>(null);
  // The labels of all sellers, or of those without a printer
  const [labelsOf, setLabelsOf] = useState<'all' | 'withoutPrinter' | null>(null);
  const labelIds = useQuery(
    api.labels.getEventLabelIds,
    labelsOf
      ? { eventId: eventId as Id<'events'>, printHelp: labelsOf === 'withoutPrinter' }
      : 'skip'
  );

  const [helperAction, setHelperAction] = useState<HelperAction | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  // Several sellers for one fee group; outlives a change of the filter
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<Id<'users'>>>(new Set());
  const [assignOpen, setAssignOpen] = useState(false);

  const event = useQuery(api.events.getEvent, { id: eventId as Id<'events'> });
  // Writing to all sellers and appointing helpers stays with the organizer (and admins),
  // helpers only see the log
  const {
    isLoading: rolesLoading,
    canManage,
    canLead: canBroadcast,
    can,
  } = useEventAccess(eventId as Id<'events'>);
  const canManageHelpers = canBroadcast;

  const now = useNowPassing([event?.endDate]);
  const vendors = useQuery(api.eventRoles.getVendorsForEvent, {
    eventId: eventId as Id<'events'>,
  }) as VendorWithCalculations[] | undefined;
  const notes = useOptionalQuery(
    api.sellerNotes.listForEvent,
    canManage ? { eventId: eventId as Id<'events'> } : 'skip'
  );
  const withNote = useMemo(() => new Set(notes?.map((entry) => entry.sellerId)), [notes]);
  // Only universal labels bring a sorting code along: one sheet for each seller's basket
  const sortSheetSellers = (vendors ?? []).flatMap((v) =>
    v.sortCode === undefined
      ? []
      : [{ sortCode: v.sortCode, name: v.name ?? '-', sellerNumber: v.sellerNumber }]
  );

  // Baskets that differ by the extra letter only
  const clashingCodes = clashingSortCodes(sortSheetSellers.map((seller) => seller.sortCode));

  useAssignMissingSellerNumbers(eventId as Id<'events'>, vendors, canManage);

  const feeGroups = event?.features?.feeGroups ?? [];
  const pendingIn = (groupId: string) =>
    (vendors ?? []).filter((v) => v.feeGroup?.pending && v.feeGroup.id === groupId).length;
  // A group gone from the settings (or another bazaar's) filters nothing
  const shownGroupFilter =
    groupFilter === 'all' || groupFilter === 'none' || feeGroups.some((g) => g.id === groupFilter)
      ? groupFilter
      : 'all';

  // Who helps at what: rights in the app and tasks of the volunteer plan
  const plan = useQuery(
    api.volunteers.plan,
    canBroadcast ? { eventId: eventId as Id<'events'>, roster: true } : 'skip'
  );
  const tasksBySeller = useMemo(() => {
    const titles = new Map(plan?.tasks.map((task) => [task.id, task.title]));
    const sellers = new Map<string, string[]>();
    for (const { userId, taskId } of plan?.entries ?? []) {
      const title = titles.get(taskId);
      if (!userId || !title) continue;
      const own = sellers.get(userId) ?? [];
      if (!own.includes(title)) sellers.set(userId, [...own, title]);
    }
    return sellers;
  }, [plan]);
  const taskTitles = [...new Set([...tasksBySeller.values()].flat())].sort((a, b) =>
    a.localeCompare(b)
  );
  // A task nobody does any more filters nothing
  const shownRoleFilter =
    roleFilter.startsWith('task:') && !taskTitles.includes(roleFilter.slice(5))
      ? 'all'
      : roleFilter;

  // What is still open, for each seller once: the filters, their numbers and the marks agree
  const works = useMemo(() => {
    const times = workTimes(event?.endDate, now);
    return new Map(vendors?.map((v) => [v._id, sellerWork(v, times)]));
  }, [vendors, event?.endDate, now]);
  const counts = useMemo(() => {
    const own = (vendors ?? []).filter((v) => !helpsOnly(v));
    const work = WORK_FILTERS.map((filter) => [
      filter,
      own.filter((v) => matchesWork(v, works.get(v._id)!, filter)).length,
    ]);
    return {
      ...(Object.fromEntries(work) as Record<WorkFilter, number>),
      all: vendors?.length ?? 0,
      helpers: (vendors ?? []).filter((v) => v.isHelper || tasksBySeller.has(v._id)).length,
      withoutItems: (vendors ?? []).filter((v) => v.withoutItems).length,
      withoutPrinter: (vendors ?? []).filter((v) => v.withoutPrinter).length,
    } satisfies Record<SellerFilter, number>;
  }, [vendors, works, tasksBySeller]);

  const filteredVendors = useMemo(() => {
    if (!vendors) return [];

    // By number, as the baskets stand at the bazaar; those without one last
    let result = [...vendors].sort(
      (a, b) => (a.sellerNumber ?? Infinity) - (b.sellerNumber ?? Infinity) || 0
    );

    const work = WORK_FILTERS.find((filter) => filter === activeFilter);
    if (work) {
      result = result.filter((v) => !helpsOnly(v) && matchesWork(v, works.get(v._id)!, work));
    }
    if (activeFilter === 'helpers') {
      result = result.filter((v) => {
        const tasks = tasksBySeller.get(v._id) ?? [];
        if (shownRoleFilter === 'all') return v.isHelper || tasks.length > 0;
        return shownRoleFilter.startsWith('task:')
          ? tasks.includes(shownRoleFilter.slice(5))
          : rightsOf(v).some((right) => shownRoleFilter === `right:${right}`);
      });
    }
    if (activeFilter === 'withoutItems') result = result.filter((v) => v.withoutItems);
    if (activeFilter === 'withoutPrinter') result = result.filter((v) => v.withoutPrinter);
    // The helpers are filtered by role instead
    if (activeFilter === 'helpers') {
      // Nothing more to filter
    } else if (shownGroupFilter === 'none') {
      result = result.filter((v) => !v.feeGroup && !helpsOnly(v));
    }
    // Unchecked self-declarations first: they hold up the intake
    else if (shownGroupFilter !== 'all') {
      result = result
        .filter((v) => v.feeGroup?.id === shownGroupFilter)
        .sort((a, b) => Number(!!b.feeGroup?.pending) - Number(!!a.feeGroup?.pending));
    }

    if (searchTerm) {
      const lowerSearch = searchTerm.toLowerCase().trim();
      // A number finds the seller with that number ("17", "Nr. 17")
      const number = Number(lowerSearch.replace(/^nr\.?\s*/, ''));
      result = result.filter(
        (v) =>
          (Number.isInteger(number) && number > 0 && v.sellerNumber === number) ||
          v.name?.toLowerCase().includes(lowerSearch) ||
          (v.email ?? v.contactEmail)?.toLowerCase().includes(lowerSearch)
      );
    }

    return result;
  }, [vendors, works, searchTerm, activeFilter, shownGroupFilter, shownRoleFilter, tasksBySeller]);

  const sellerCount = (vendors ?? []).filter((v) => v.sells).length;
  const started = !!event && event.startDate <= now;
  const ended = !!event && event.endDate < now;
  const intakeOpen = !event || intakeStart(event) <= now;
  const printList = () => {
    if (!event || !vendors) return;
    setPrinting({
      title: t('sellers.printList'),
      text: t('sellers.printListHint'),
      load: async () => {
        const { sellerListFile } = await import('../../../../lib/sellerListPdf');
        return sellerListFile(
          event,
          vendors.filter((v) => v.sells)
        );
      },
    });
  };
  const printSortSheets = () =>
    setPrinting({
      title: t('sellers.sortSheets'),
      text: t('sellers.sortSheetsHint'),
      load: async () => {
        const { sortSheetsFile } = await import('../../../../lib/sortSheetsPdf');
        return sortSheetsFile(sortSheetSellers, t('sellers.sortClashNote'));
      },
    });
  const openBroadcast = (audience: BroadcastAudience) => {
    setBroadcastAudience(audience);
    setBroadcastOpen(true);
  };

  // Shift groups are earned by finished shifts, nobody is put into them
  const canAssign = canBroadcast && feeGroups.some((group) => group.assignment !== 'shifts');
  const selecting = selectMode && canAssign;
  // A fee group is for who sells: helpers without a seller number are left out
  const selectable = filteredVendors.filter((v) => !helpsOnly(v));
  const selected = (vendors ?? []).filter((v) => selectedIds.has(v._id));
  const shownSelected = filteredVendors.filter((v) => selectedIds.has(v._id)).length;
  const toggle = (vendorId: Id<'users'>) =>
    setSelectedIds((ids) => {
      const next = new Set(ids);
      if (!next.delete(vendorId)) next.add(vendorId);
      return next;
    });
  const stopSelecting = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const share = useShareEvent(eventId as Id<'events'>, event?.title ?? '');
  const openSeller = (vendorId: Id<'users'>) => {
    sessionStorage.setItem(LAST_SELLER, vendorId);
    navigate(sellerPath(eventId!, vendorId));
  };
  // Phones: the filter a link chose may be outside the row; only the row moves, not the page
  const filterRow = useRef<HTMLDivElement>(null);
  const counted = !!vendors;
  useEffect(() => {
    const row = filterRow.current;
    const chosen = row?.querySelector<HTMLElement>('[data-state=active]');
    if (!row || !chosen) return;
    row.scrollLeft = chosen.offsetLeft - (row.clientWidth - chosen.offsetWidth) / 2;
  }, [activeFilter, counted]);
  // Back from a seller: the row they were opened from, not the top of a long list
  const listed = filteredVendors.length > 0;
  useEffect(() => {
    if (!listed) return;
    const last = sessionStorage.getItem(LAST_SELLER);
    sessionStorage.removeItem(LAST_SELLER);
    if (!last) return;
    const rows = document.querySelectorAll<HTMLElement>(
      `[data-seller-trigger="${CSS.escape(last)}"]`
    );
    // The table and the cards of phones both have one
    const row = [...rows].find((candidate) => candidate.getClientRects().length > 0);
    row?.scrollIntoView({ block: 'center' });
    row?.focus({ preventScroll: true });
  }, [listed]);

  const handleSelectVendor = (vendorId: Id<'users'>) => {
    if (!selecting) openSeller(vendorId);
    else if (selectable.some((v) => v._id === vendorId)) toggle(vendorId);
  };
  // The name is the row's link, so the keyboard gets there, too
  const nameButton = (v: VendorWithCalculations) =>
    selecting ? (
      <span className="break-words font-medium">{v.name}</span>
    ) : (
      <Link
        to={sellerPath(eventId!, v._id)}
        data-seller-trigger={v._id}
        className="break-words rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={(e) => {
          e.stopPropagation();
          sessionStorage.setItem(LAST_SELLER, v._id);
        }}
      >
        {v.name}
      </Link>
    );
  const selectBox = (v: VendorWithCalculations) =>
    !helpsOnly(v) && (
      <Checkbox
        className="size-5"
        checked={selectedIds.has(v._id)}
        aria-label={t('sellerSelection.select', { name: v.name })}
        onClick={(e) => e.stopPropagation()}
        onCheckedChange={() => toggle(v._id)}
      />
    );
  const noteMark = (v: VendorWithCalculations) =>
    withNote.has(v._id) && (
      <StickyNote
        role="img"
        aria-label={t('sellerNote.has')}
        className="size-3.5 shrink-0 text-muted-foreground"
      />
    );

  const pendingGroups =
    activeFilter === 'helpers' || shownGroupFilter === 'all' || shownGroupFilter === 'none'
      ? 0
      : pendingIn(shownGroupFilter);
  const emptyText =
    activeFilter === 'helpers' && !searchTerm && shownRoleFilter === 'all'
      ? t('sellers.noHelpers')
      : undefined;

  // The details used to open over the list
  const linkedSeller = params.get('seller');
  if (linkedSeller) return <Navigate to={sellerPath(eventId!, linkedSeller)} replace />;
  if (rolesLoading) return <PageSkeleton />;
  if (!canManage) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;

  // The role column only when someone in the list has one: else it stays empty
  // Helpers without the right to them get neither contact details nor amounts
  const showData = can('sellerData');
  const showAmounts = !vendors?.some((v) => v.amountsHidden);
  const showRoles = filteredVendors.some(
    (v) => v.isHelper || event?.organizerId === v._id || activeFilter === 'helpers'
  );

  return (
    <div className="page-wide space-y-6 pb-20">
      <PageHeader
        title={t('sellers.title')}
        description={vendors && headcount(t, sellerCount, vendors.filter((v) => v.isHelper).length)}
        actions={
          // Phones: one line, the main action wide, the others as icons
          <div className="flex gap-2 sm:flex-wrap">
            {canBroadcast && (
              <Button
                variant="outline"
                className="gap-2 max-sm:hidden"
                onClick={() => openBroadcast('all')}
              >
                <Megaphone className="h-4 w-4" /> {t('sellers.broadcast')}
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  <Printer className="max-sm:hidden" />
                  <span className="max-sm:hidden">{t('sellers.print')}</span>
                  {/* Phones: the message is in here too, icons alone would be a riddle */}
                  <span className="sm:hidden">{t('sellers.more')}</span>
                  <ChevronDown className="opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-w-xs">
                {canBroadcast && (
                  <DropdownMenuItem className="sm:hidden" onSelect={() => openBroadcast('all')}>
                    <Megaphone /> {t('sellers.broadcast')}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => setLabelsOf('all')}>
                  <Tags />{' '}
                  <Choice title={t('sellers.allLabels')} text={t('sellers.allLabelsHint')} />
                </DropdownMenuItem>
                {sortSheetSellers.length > 0 && (
                  <DropdownMenuItem onSelect={printSortSheets}>
                    <Package />
                    <Choice title={t('sellers.sortSheets')} text={t('sellers.sortSheetsHint')} />
                  </DropdownMenuItem>
                )}
                {event && (
                  <DropdownMenuItem onSelect={printList}>
                    <ListOrdered />
                    <Choice title={t('sellers.printList')} text={t('sellers.printListHint')} />
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            {ended && can('payout') && (
              <Button
                asChild
                // Yellow only while somebody is still to be settled
                variant={counts.payout > 0 && !selecting ? 'default' : 'outline'}
                className="max-sm:flex-1"
              >
                <Link to={`/events/view/${eventId}/settle`}>
                  {t('cash.settleNow')} <ArrowRight />
                </Link>
              </Button>
            )}
            {!ended && (can('intake') || canManageHelpers) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    // The next step only before the start; while selecting it is in the bar below
                    variant={selecting || started ? 'outline' : 'default'}
                    className="max-sm:flex-1"
                  >
                    <UserPlus /> {t(canManageHelpers ? 'sellers.inviteMenu' : 'sellers.add')}
                    <ChevronDown className="opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-w-xs">
                  {canManageHelpers && (
                    <>
                      <DropdownMenuItem onSelect={() => setInviteOpen(true)}>
                        <Mail />
                        <Choice title={t('sellers.invite')} text={t('sellers.inviteHint')} />
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => navigate(`/events/view/${eventId}/regulars`)}
                      >
                        <History />
                        <Choice title={t('sellers.regulars')} text={t('sellers.regularsHint')} />
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void share()}>
                        <Share2 />
                        <Choice title={t('sellers.shareLink')} text={t('sellers.shareLinkHint')} />
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setHelperPickerOpen(true)}>
                        <ShieldCheck />
                        <Choice title={t('sellers.addHelper')} text={t('sellers.addHelperHint')} />
                      </DropdownMenuItem>
                    </>
                  )}
                  {can('intake') && (
                    <>
                      <DropdownMenuSeparator className="first:hidden" />
                      <DropdownMenuItem onSelect={() => setWalkInDialogOpen(true)}>
                        <UserPlus />
                        <Choice title={t('sellers.walkIn')} text={t('sellers.walkInHint')} />
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        }
      />

      {event && (
        <RegistrationPanel
          event={event}
          canSwitch={canBroadcast}
          sellers={vendors && sellerCount}
        />
      )}

      {canBroadcast && event && <ApplicationsBar event={event} />}

      {canBroadcast && (
        <RegularsBar
          eventId={eventId as Id<'events'>}
          offer={!!event && event.startDate > Date.now() && !!vendors && sellerCount === 0}
        />
      )}

      {clashingCodes.size > 0 && (
        <Notice variant="warning">{t('sellers.sortClash', { count: clashingCodes.size })}</Notice>
      )}

      {/* Nobody there yet: nothing to filter or search */}
      <div className="space-y-4" hidden={vendors?.length === 0}>
        <Tabs value={activeFilter} onValueChange={(v) => setActiveFilter(v as SellerFilter)}>
          {/* Phones: one row to swipe, a fade at the edge says so */}
          <TabsList
            ref={filterRow}
            aria-label={t('sellers.filter.label')}
            className="flex h-auto w-full justify-start overflow-x-auto scroll-edges *:shrink-0 *:grow-0 *:sm:px-3"
          >
            {SELLER_FILTERS.filter(
              (filter) => !RARE.includes(filter) || activeFilter === filter || counts[filter] > 0
            ).map((filter) => (
              <TabsTrigger key={filter} value={filter} className="gap-1.5">
                {t(`sellers.filter.${filter}`)}
                {vendors && (
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {counts[filter]}
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          {activeFilter === 'helpers' && (
            <NativeSelect
              aria-label={t('sellers.filterRole')}
              className="w-full sm:w-52"
              value={shownRoleFilter}
              onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}
            >
              <option value="all">{t('sellers.allRoles')}</option>
              <optgroup label={t('sellers.roleRights')}>
                {HELPER_PERMISSIONS.map((right) => (
                  <option key={right} value={`right:${right}`}>
                    {t(`sellers.roleShort.${right}`)}
                  </option>
                ))}
              </optgroup>
              {taskTitles.length > 0 && (
                <optgroup label={t('sellers.roleTasks')}>
                  {taskTitles.map((title) => (
                    <option key={title} value={`task:${title}`}>
                      {title}
                    </option>
                  ))}
                </optgroup>
              )}
            </NativeSelect>
          )}
          {activeFilter !== 'helpers' && feeGroups.length > 0 && (
            <NativeSelect
              aria-label={t('sellerFeeGroup.filter')}
              className="w-full sm:w-44"
              value={shownGroupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
            >
              <option value="all">{t('sellerFeeGroup.allGroups')}</option>
              {feeGroups.map((group) => {
                const pending = pendingIn(group.id);
                return (
                  <option key={group.id} value={group.id}>
                    {pending > 0
                      ? t('sellerFeeGroup.withPending', { group: group.label, count: pending })
                      : group.label}
                  </option>
                );
              })}
              <option value="none">{t('sellerFeeGroup.none')}</option>
            </NativeSelect>
          )}
          <div className="flex w-full gap-2 sm:w-auto">
            <SearchInput
              className="min-w-0 flex-1 sm:w-72 sm:flex-none"
              placeholder={t(showData ? 'sellers.search' : 'sellers.searchName')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <Button
              variant="outline"
              size="icon"
              aria-label={t('scanner.sellerTitle')}
              title={t('scanner.sellerTitle')}
              onClick={() => setScannerOpen(true)}
            >
              <ScanLine className="h-4 w-4" />
            </Button>
            {canAssign && (
              <Button
                variant="outline"
                size="icon"
                aria-pressed={selecting}
                aria-label={t('sellerSelection.start')}
                title={t('sellerSelection.startHint')}
                className={cn(selecting && 'border-primary bg-primary/10 text-primary')}
                onClick={() => (selecting ? stopSelecting() : setSelectMode(true))}
              >
                <ListChecks className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>

      {activeFilter === 'withoutItems' && vendors && (
        <SellersWithoutItems
          eventId={eventId as Id<'events'>}
          count={counts.withoutItems}
          canAct={canBroadcast}
          over={!!event && event.endDate < Date.now()}
          onRemind={() => openBroadcast('withoutItems')}
        />
      )}

      {activeFilter === 'withoutPrinter' && counts.withoutPrinter > 0 && (
        <Notice
          icon={Printer}
          title={t('sellers.withoutPrinterCount', { count: counts.withoutPrinter })}
          data-testid="sellers-without-printer"
          action={
            <Button variant="outline" onClick={() => setLabelsOf('withoutPrinter')}>
              <Tags /> {t('sellers.printTheirLabels')}
            </Button>
          }
        >
          {t('sellers.withoutPrinterHint')}
        </Notice>
      )}

      {activeFilter === 'transfer' && (
        <Notice
          icon={Landmark}
          action={
            can('payout') && (
              <Button asChild variant="outline" size="sm">
                <Link to={`/events/view/${eventId}/transfers`}>{t('settle.openTransfers')}</Link>
              </Button>
            )
          }
        >
          {t('sellers.filter.transferHint')}
        </Notice>
      )}

      {pendingGroups > 0 && (
        <Notice variant="warning" role="status" icon={BadgePercent}>
          {t('sellerFeeGroup.pendingCount', { count: pendingGroups })}
        </Notice>
      )}

      {/* Table only where it fits; the side menu takes room on tablets, too */}
      <div className="@container">
        <div className="hidden @4xl:block bg-card border rounded-xl overflow-hidden shadow-xs">
          <Table>
            <TableHeader>
              <TableRow>
                {selecting && <TableHead className="w-10" />}
                <TableHead>{t('sellers.participant')}</TableHead>
                {showData && <TableHead>{t('sellers.details')}</TableHead>}
                {showAmounts && (
                  <TableHead className="text-right">{t('sellers.revenue')}</TableHead>
                )}
                <TableHead>{t('sellers.status')}</TableHead>
                {showRoles && <TableHead className="text-center">{t('sellers.role')}</TableHead>}
                <TableHead className="w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredVendors.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={
                      3 + [selecting, showData, showAmounts, showRoles].filter(Boolean).length
                    }
                    className="h-32 text-center text-muted-foreground italic"
                  >
                    {vendors ? (
                      (emptyText ?? t('sellers.noneForFilter'))
                    ) : (
                      <Skeleton className="h-20 w-full" />
                    )}
                  </TableCell>
                </TableRow>
              ) : (
                filteredVendors.map((v) => {
                  const isOwner = event?.organizerId === v._id;
                  return (
                    <TableRow
                      key={v._id}
                      className="cursor-pointer hover:bg-muted/50 transition-colors group"
                      data-state={selecting && selectedIds.has(v._id) ? 'selected' : undefined}
                      onClick={() => handleSelectVendor(v._id)}
                    >
                      {selecting && <TableCell>{selectBox(v)}</TableCell>}
                      <TableCell className="whitespace-normal">
                        <div className="flex items-center gap-3">
                          <div className="h-9 w-9 bg-primary/10 rounded-full flex items-center justify-center text-primary shrink-0">
                            {isOwner ? (
                              <Crown className="h-5 w-5" />
                            ) : (
                              <SellerInitials name={v.name} />
                            )}
                          </div>
                          <div className="flex flex-col min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              {nameButton(v)}
                              <SellerNumberBadge number={v.sellerNumber} />
                              {v.managedByEventId && <WalkInBadge />}
                              {v.excluded && <ExcludedBadge exclusion={v.excluded} />}
                              <FeeGroupBadge group={v.feeGroup} />
                              {noteMark(v)}
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      {showData && (
                        <TableCell className="whitespace-normal">
                          <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                            {(v.email ?? v.contactEmail) && (
                              <div className="flex items-center gap-1.5">
                                <Mail className="h-3 w-3" /> {v.email ?? v.contactEmail}
                              </div>
                            )}
                            {v.phone && (
                              <div className="flex items-center gap-1.5">
                                <Phone className="h-3 w-3" /> {v.phone}
                              </div>
                            )}
                          </div>
                        </TableCell>
                      )}
                      {showAmounts && (
                        <TableCell className="text-right">
                          <div className="font-medium tabular-nums">
                            {!helpsOnly(v) && `${formatPrice(v.totalRevenue)} €`}
                          </div>
                        </TableCell>
                      )}
                      <TableCell className="whitespace-normal">
                        {!helpsOnly(v) && (
                          <SellerWorkBadges
                            vendor={v}
                            work={works.get(v._id)!}
                            intakeOpen={intakeOpen}
                          />
                        )}
                      </TableCell>
                      {showRoles && (
                        <TableCell
                          className={cn(
                            'whitespace-normal text-center',
                            activeFilter === 'helpers' && 'min-w-40'
                          )}
                        >
                          {isOwner ? (
                            <Badge variant="default" className="bg-primary hover:bg-primary gap-1">
                              <Crown className="h-3 w-3" /> {t('sellers.owner')}
                            </Badge>
                          ) : v.isHelper ? (
                            <Badge variant="secondary" className="gap-1">
                              <ShieldCheck className="h-3 w-3" /> {t('sellers.helpers')}
                            </Badge>
                          ) : null}
                          {activeFilter === 'helpers' && (
                            <HelperRoles
                              vendor={v}
                              tasks={tasksBySeller.get(v._id)}
                              className="mt-1 @4xl:justify-center"
                            />
                          )}
                        </TableCell>
                      )}
                      <TableCell>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary transition-colors" />
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        <div className="grid gap-4 @2xl:grid-cols-2 @4xl:hidden">
          {filteredVendors.length === 0 ? (
            <div className="p-12 text-center text-muted-foreground bg-card border rounded-xl italic @2xl:col-span-2">
              {vendors ? (emptyText ?? t('sellers.none')) : <Skeleton className="h-20 w-full" />}
            </div>
          ) : (
            filteredVendors.map((v) => {
              const isOwner = event?.organizerId === v._id;
              return (
                <div
                  key={v._id}
                  className={cn(
                    'flex cursor-pointer flex-col gap-3 bg-card border rounded-xl p-4 shadow-xs',
                    selecting && selectedIds.has(v._id) && 'border-primary'
                  )}
                  onClick={() => handleSelectVendor(v._id)}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="h-10 w-10 shrink-0 bg-primary/10 rounded-full flex items-center justify-center text-primary">
                        {isOwner ? <Crown className="h-6 w-6" /> : <SellerInitials name={v.name} />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {nameButton(v)}
                          <SellerNumberBadge number={v.sellerNumber} />
                          {v.managedByEventId && <WalkInBadge />}
                          {v.excluded && <ExcludedBadge exclusion={v.excluded} />}
                          <FeeGroupBadge group={v.feeGroup} />
                          {noteMark(v)}
                          {isOwner && <Crown className="h-3.5 w-3.5 text-primary" />}
                          {v.isHelper && !isOwner && (
                            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                          )}
                        </div>
                        <div className="break-all text-xs text-muted-foreground">
                          {v.email ?? v.contactEmail}
                        </div>
                        {activeFilter === 'helpers' && (
                          <HelperRoles
                            vendor={v}
                            tasks={tasksBySeller.get(v._id)}
                            className="mt-1"
                          />
                        )}
                      </div>
                    </div>
                    {selecting ? (
                      selectBox(v)
                    ) : (
                      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
                    )}
                  </div>

                  {!helpsOnly(v) && (
                    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pt-2 border-t">
                      {showAmounts && (
                        <div>
                          <div className="text-xs text-muted-foreground">
                            {t('sellers.revenue')}
                          </div>
                          <div className="text-base font-semibold tabular-nums">
                            {formatPrice(v.totalRevenue)} €
                          </div>
                        </div>
                      )}
                      <div>
                        <div className="text-xs text-muted-foreground">{t('sellers.status')}</div>
                        <SellerWorkBadges
                          vendor={v}
                          work={works.get(v._id)!}
                          intakeOpen={intakeOpen}
                          className="mt-1"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {selecting && (
        <SellerSelectionBar
          count={selected.length}
          hidden={selected.length - shownSelected}
          moreHits={selectable.length > shownSelected}
          onSelectHits={() =>
            setSelectedIds((ids) => new Set([...ids, ...selectable.map((v) => v._id)]))
          }
          onClear={() => setSelectedIds(new Set())}
          onAssign={() => setAssignOpen(true)}
          onStop={stopSelecting}
        />
      )}

      {canManageHelpers && <OpenInvitations eventId={eventId as Id<'events'>} />}

      {activeFilter === 'all' && !searchTerm && (
        <BroadcastList eventId={eventId as Id<'events'>} title={t('sellers.sentMessages')} />
      )}

      <TeamScanner
        eventId={eventId as Id<'events'>}
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onSeller={openSeller}
      />
      {canAssign && event && (
        <FeeGroupAssignDialog
          eventId={eventId as Id<'events'>}
          sellerIds={selected.map((v) => v._id)}
          vendors={vendors ?? []}
          groups={feeGroups}
          commission={event.commission}
          open={assignOpen}
          onOpenChange={setAssignOpen}
          onDone={stopSelecting}
        />
      )}
      <BroadcastDialog
        eventId={eventId as Id<'events'>}
        initialAudience={broadcastAudience}
        open={broadcastOpen}
        onOpenChange={setBroadcastOpen}
      />
      {canManageHelpers && vendors && (
        <HelperPickerDialog
          vendors={vendors}
          ownerId={event?.organizerId}
          open={helperPickerOpen}
          onOpenChange={setHelperPickerOpen}
          onPick={(vendor) => {
            setHelperPickerOpen(false);
            setHelperAction({ mode: 'add', vendor });
          }}
        />
      )}
      {canManageHelpers && (
        <InviteDialog
          eventId={eventId as Id<'events'>}
          vendors={vendors ?? []}
          open={inviteOpen}
          onOpenChange={setInviteOpen}
        />
      )}
      <WalkInSellerDialog
        eventId={eventId as Id<'events'>}
        open={walkInDialogOpen}
        onOpenChange={setWalkInDialogOpen}
        vendors={vendors}
        // They stand at the table with their items: straight to the first one
        onCreated={(vendorId) =>
          navigate(sellerPath(eventId!, vendorId), { state: { addItem: true } })
        }
        onOpenSeller={openSeller}
      />

      <LabelPrintDialog
        open={labelsOf !== null}
        onOpenChange={(open) => !open && setLabelsOf(null)}
        selection={labelIds ?? NO_LABELS}
        offerMissing
        eventId={eventId}
      />
      <PrintDialog print={printing} onClose={() => setPrinting(null)} />

      <HelperRoleDialog
        eventId={eventId as Id<'events'>}
        action={helperAction}
        onActionChange={setHelperAction}
      />
    </div>
  );
}

/** An entry of the menus on top: what it is, and one line what for */
function Choice({ title, text }: { title: string; text: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      {title}
      <span className="text-xs text-muted-foreground">{text}</span>
    </span>
  );
}
