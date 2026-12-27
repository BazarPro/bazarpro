import { useEffect, useMemo, useState } from 'react';
import { Crown, Mail, MapPin, PackageCheck, Phone, StickyNote, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { helpsOnly, needsRelease } from '../../../../../components/helpers/volunteerNames';
import { ExcludedBadge } from '../../../../../components/participation/ExcludedBadge';
import { IntakeOfflineNotice } from '../../../../../components/scanner/IntakeOfflineNotice';
import { SellerNoteLines } from '../../../../../components/sellers/details/SellerNoteLines';
import { SellerSteps } from '../../../../../components/sellers/details/SellerSections';
import {
  countItems,
  promisedBy,
  sellerSteps,
} from '../../../../../components/sellers/details/sellerSteps';
import { FeeGroupBadge } from '../../../../../components/sellers/FeeGroupBadge';
import { SellerInitials } from '../../../../../components/sellers/SellerInitials';
import { SellerNumberBadge } from '../../../../../components/sellers/SellerNumberBadge';
import { SellerPrintMenu } from '../../../../../components/sellers/SellerPrintMenu';
import { SortMarkBadge } from '../../../../../components/sellers/SortMarkBadge';
import { PageSkeleton } from '../../../../../components/ui/loading';
import { Notice } from '../../../../../components/ui/notice';
import { PageHeader } from '../../../../../components/ui/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../../../components/ui/tabs';
import { WalkInBadge } from '../../../../../components/walkIn/WalkInBadge';
import { countryName } from '../../../../../i18n/countries';
import { api } from '../../../../../lib/api/functions';
import { useQuery } from '../../../../../lib/api/react';
import type { Id, VendorWithCalculations } from '../../../../../lib/api/types';
import {
  SELLER_VIEWS,
  sellerPath,
  sellersPath,
  type SellerView,
} from '../../../../../lib/sellerPath';
import { workTimes } from '../../../../../lib/sellerWork';
import { InventoryItems } from '../components/InventoryItems';
import { OfflineQueueRefused } from '../components/OfflineQueueRefused';
import type { ProductManagementTab } from '../components/ProductManagementList';
import { useInventory } from '../components/useInventory';
import { ExcludedNotice } from './ExcludedNotice';
import { SellerInfo } from './SellerInfo';
import { SellerIntake } from './SellerIntake';
import { SellerMenu } from './SellerMenu';
import { SellerSettlement } from './SellerSettlement';

const TAB_ICONS = { intake: PackageCheck, settlement: Wallet, info: StickyNote };

/**
 * Everything about one seller of a bazaar, the only place for it (#432): what is open on top,
 * then handing in, settling, and notes and shifts. The seller list, the items, the scanner and
 * every other link to a seller lead here.
 */
export function SellerPage() {
  const { t } = useTranslation('organizer');
  const { eventId, sellerId } = useParams() as { eventId: Id<'events'>; sellerId: Id<'users'> };
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const inventory = useInventory(eventId);
  const { access, event, vendors, vendorById, products, now, intake } = inventory;
  const { can, canLead, canManage } = access;
  const plan = useQuery(api.volunteers.plan, canLead ? { eventId, roster: true } : 'skip');
  const vendor = vendorById.get(sellerId);
  const items = useMemo(
    () => products?.filter((product) => product.vendorId === sellerId),
    [products, sellerId]
  );
  const counts = useMemo(() => countItems(items ?? []), [items]);

  // Straight to the form for the first item of a seller just created at the table
  const [addItem, setAddItem] = useState(false);
  useEffect(() => {
    if (!(location.state as { addItem?: boolean } | null)?.addItem) return;
    setAddItem(true);
    void navigate(location.pathname + location.search, { replace: true, state: {} });
  }, [location, navigate]);

  const settles = can('payout');
  const linked = params.get('view') as SellerView | null;
  // The bazaar is over or nothing more to take in, the fee included: the settlement is next.
  // Decided once, not under the hand of somebody who just accepted the last item
  const [firstView, setFirstView] = useState<{ sellerId: string; view: SellerView } | null>(null);
  if (items && event && vendors && !access.isLoading && firstView?.sellerId !== sellerId) {
    const over = event.endDate <= now;
    const handedIn = counts.accepted > 0 && counts.announced === 0 && !vendor?.prepaidFeeDue;
    setFirstView({ sellerId, view: settles && (over || handedIn) ? 'settlement' : 'intake' });
  }
  const wanted = linked && SELLER_VIEWS.includes(linked) ? linked : (firstView?.view ?? 'intake');
  const view = wanted === 'settlement' && !settles ? 'intake' : wanted;

  const update = (changes: Record<string, string | null>) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true, state: { keepScroll: true } }
    );

  if (access.isLoading) return <PageSkeleton variant="list" />;
  if (!canManage) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;
  const trail = [{ label: t('sellers.title'), to: sellersPath(eventId) }];
  if (!vendors || !items || !event) return <PageSkeleton variant="list" />;
  if (!vendor) {
    return (
      <div className="page-wide space-y-6">
        <PageHeader title={t('sellerDetails.unknown')} trail={trail} />
        <Notice>{t('sellerDetails.unknownText')}</Notice>
      </div>
    );
  }

  const onlyHelps = helpsOnly(vendor);
  const isOwner = event.organizerId === vendor._id;
  const times = workTimes(event.endDate, now);
  const unconfirmed = (vendor.itemsUnconfirmed ?? 0) > 0;
  // What only the nightly cron marked as returned is still there, too
  const unsold = items.filter(
    (item) =>
      item.status === 'available' ||
      (unconfirmed &&
        item.status === 'returned' &&
        item.autoReturnedAt !== undefined &&
        !item.missing)
  );
  const toReturn = times.over && !times.closed ? unsold : [];
  const shifts = plan
    ? promisedBy(plan, vendor._id)
        .filter(({ entry, task }) => needsRelease(entry, task, vendors, event.organizerId))
        .map(({ entry, task }) => ({ id: entry.id, title: task.title }))
    : [];
  const views = SELLER_VIEWS.filter((entry) => entry !== 'settlement' || settles);
  const list = (
    <InventoryItems
      inventory={inventory}
      items={items}
      showSeller={false}
      tab={(params.get('tab') as ProductManagementTab | null) ?? 'all'}
      onTabChange={(tab) => update({ tab: tab === 'all' ? null : tab, returned: null })}
      filterKey={sellerId}
      autoReturnedOnly={params.get('returned') === 'auto'}
      onAutoReturnedOnlyChange={(only) => update({ returned: only ? 'auto' : null })}
    />
  );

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
      <PageHeader
        trail={trail}
        current={vendor.name ?? '-'}
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span
              aria-hidden
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-base text-primary"
            >
              {isOwner ? <Crown className="size-5" /> : <SellerInitials name={vendor.name} />}
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{vendor.name}</span>
          </span>
        }
        description={
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 empty:hidden">
              <SellerNumberBadge number={vendor.sellerNumber} />
              {vendor.sortCode !== undefined && (
                <SortMarkBadge code={vendor.sortCode} className="h-9" />
              )}
              {vendor.managedByEventId && <WalkInBadge />}
              {vendor.excluded && <ExcludedBadge exclusion={vendor.excluded} />}
              <FeeGroupBadge group={vendor.feeGroup} />
            </div>
            {can('sellerData') && <Contact vendor={vendor} />}
          </div>
        }
        actions={
          <div className="flex items-center gap-2 self-start">
            {!onlyHelps && (
              <SellerPrintMenu
                eventId={eventId}
                event={event}
                seller={vendor}
                items={items}
                vendors={vendors}
              />
            )}
            <SellerMenu inventory={inventory} vendor={vendor} items={counts} />
          </div>
        }
      />

      <ExcludedNotice
        eventId={eventId}
        vendor={vendor}
        canReadmit={canLead && !vendor.managedByEventId}
      />
      <SellerSteps
        steps={sellerSteps(vendor, counts, times)}
        shifts={shifts}
        vendor={vendor}
        can={can}
        paths={{
          intake: sellerPath(eventId, sellerId, 'intake'),
          settlement: sellerPath(eventId, sellerId, 'settlement'),
          plan: `/events/view/${eventId}/volunteers`,
        }}
      />
      {/* Written and changed below "info"; here to read while working on the items */}
      {!onlyHelps && view !== 'info' && <SellerNoteLines eventId={eventId} sellerId={vendor._id} />}

      {onlyHelps ? (
        <SellerInfo inventory={inventory} vendor={vendor} plan={plan} />
      ) : (
        <Tabs
          // The boxes keep nothing of another seller
          key={sellerId}
          value={view}
          onValueChange={(next) => update({ view: next })}
          className="gap-6"
        >
          <TabsList
            // Large text on a small phone: a row to swipe instead of a page too wide
            className="flex h-11 w-full justify-start overflow-x-auto scroll-edges *:flex-[1_0_0] *:min-w-max"
          >
            {views.map((entry) => {
              const Icon = TAB_ICONS[entry];
              return (
                <TabsTrigger key={entry} value={entry} className="gap-2 px-2">
                  <Icon aria-hidden className="hidden size-4 sm:block" />
                  {entry === 'info'
                    ? t('sellerDetails.info')
                    : t(entry === 'intake' ? 'products.acceptance' : 'products.settlement')}
                </TabsTrigger>
              );
            })}
          </TabsList>
          <TabsContent value="intake" className="space-y-6">
            <SellerIntake
              inventory={inventory}
              vendor={vendor}
              items={items}
              counts={counts}
              toReturn={toReturn}
              addItem={addItem}
              onAddItemChange={setAddItem}
            />
            {items.length > 0 && list}
          </TabsContent>
          {settles && (
            <TabsContent value="settlement" className="space-y-6">
              <SellerSettlement
                inventory={inventory}
                vendor={vendor}
                items={items}
                counts={counts}
                unsold={vendor.paid ? toReturn : unsold}
              />
              {items.length > 0 && list}
            </TabsContent>
          )}
          <TabsContent value="info">
            <SellerInfo inventory={inventory} vendor={vendor} plan={plan} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function Contact({ vendor }: { vendor: VendorWithCalculations }) {
  const mail = vendor.email ?? vendor.contactEmail;
  const place = [vendor.zipCode, vendor.city].filter(Boolean).join(' ');
  const address = [vendor.street, place, place && vendor.country && countryName(vendor.country)]
    .filter(Boolean)
    .join(', ');
  if (!mail && !vendor.phone && !address) return null;
  const link = 'inline-flex min-w-0 items-center gap-1.5 hover:text-foreground hover:underline';
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {vendor.phone && (
        <a href={`tel:${vendor.phone}`} className={link}>
          <Phone aria-hidden className="size-3.5 shrink-0" /> {vendor.phone}
        </a>
      )}
      {mail && (
        <a href={`mailto:${mail}`} className={link}>
          <Mail aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 break-all">{mail}</span>
        </a>
      )}
      {address && (
        <address className="flex min-w-0 items-start gap-1.5 not-italic">
          <MapPin aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{address}</span>
        </address>
      )}
    </div>
  );
}
