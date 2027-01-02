import { Notice } from '../../components/ui/notice';
import { EmptyState } from '../../components/ui/empty-state';
import { PageHeader } from '../../components/ui/page-header';
import { useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  ArrowRight,
  Calendar,
  CalendarPlus,
  FilePen,
  ChevronDown,
  MapPin,
  Package,
  Plus,
  Printer,
  Receipt,
  Search,
} from 'lucide-react';
import { useOptionalQuery, useQuery, useQueryResult } from '../../lib/api/react';
import { api } from '../../lib/api/functions';
import type { Doc, FunctionReturnType } from '../../lib/api/types';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { type NextStep } from '../../components/ui/next-steps';
import { BazaarRoadmap } from '../../components/ui/bazaar-roadmap';
import { PageBand } from '../../components/ui/page-band';
import { Card, CardContent } from '../../components/ui/card';
import { StorageImage } from '../../components/ui/StorageImage';
import { ListSkeleton, Loading, PageSkeleton } from '../../components/ui/loading';
import { Skeleton } from '../../components/ui/skeleton';
import { useUserRole, type UserRole } from '../../context/UserRoleContext';
import { useFeatureFlags } from '../../hooks/useFeatureFlags';
import { useInstanceConfig } from '../../hooks/useInstanceConfig';
import { useEventMoment } from '../../hooks/useEventMoment';
import { useNowPassing } from '../../hooks/useNowPassing';
import { useMarkNoticesSeen } from '../../hooks/useMarkNoticesSeen';
import { selectedOrCurrent, useSelectedEventId } from '../../lib/selectedEvent';
import { cn, formatDateRangeDE, formatDateTimeDE, formatPrice } from '../../lib/utils';
import { AdminOverviewPage } from '../administrator/AdminOverviewPage';
import { formatEventPlace } from '../../shared/eventJsonLd';
import { EventApprovalBadge } from '../../components/events/EventApprovalBadge';
import { EventPublicationBadge } from '../../components/events/EventPublicationBadge';
import { DiscountPhase } from '../../components/events/DiscountPhase';
import { EventPhaseBadge } from '../../components/events/EventPhaseBadge';
import { resolveEventFeatures, sellerDates } from '../../shared/eventFeatures';
import { formatBerlinRange } from '../../shared/berlinTime';
import { currentLocale } from '../../i18n';
import { labelMissing } from '../../hooks/useMyProductsFilters';
import { isNear, toCollect } from '../../lib/toCollect';
import { myBazaarPath } from '../../lib/myBazaarPath';
import { LabelPrintDialog } from '../../components/products/LabelPrintDialog';
import { eventApproval } from '../../lib/eventApproval';
import { eventDraftTitle } from '../../lib/eventDraft';
import { MyBazaars } from '../../components/participation/MyBazaars';

/**
 * Start page for signed-in users (#158), one per role of the role switch: sellers see
 * their next bazaar, organizers their own bazaars, admins the admin overview. Switching
 * the role on this page swaps the content in place. Visitors get the landing page.
 */
export function DashboardPage() {
  const { role } = useUserRole();
  const access = useQuery(api.instance.getMyAccess, {});
  const isAdmin = useQuery(api.moderation.isViewerAdmin, {}) ?? false;
  const user = useQuery(api.users.viewer);

  // A remembered role the account no longer has falls back to selling
  const shown: UserRole =
    (role === 'organizer' && access && !access.canOrganize) ||
    (role === 'administrator' && !isAdmin)
      ? 'participant'
      : role;

  if (!user) {
    return <PageSkeleton />;
  }

  // Organizers go straight to the bazaar they work on; all bazaars are on /my-events
  if (shown === 'organizer') return <OrganizerHome />;

  // The fade on a new page or role comes from the page frame (ResponsiveSidebar)
  return shown === 'administrator' ? (
    <AdminOverviewPage />
  ) : (
    <div className="page-wide space-y-8">
      <DemoNotice />
      <SellerOverview name={user.firstName || user.name} />
    </div>
  );
}

/**
 * `/` for organizers: the overview of the chosen (or most current) bazaar. Only without
 * any bazaar the list with the button for a new one stays.
 */
function OrganizerHome() {
  const events = useQuery(api.events.getMyEvents, { includePast: true });
  const selectedId = useSelectedEventId();
  if (events === undefined) return <PageSkeleton />;
  const selected = selectedOrCurrent(events, selectedId);
  if (selected) return <Navigate to={`/events/view/${selected._id}`} replace />;
  return <AllBazaarsPage />;
}

/** `/my-events`: every bazaar of the organizer, the drafts and a new one. */
export function AllBazaarsPage() {
  const access = useQuery(api.instance.getMyAccess, {});
  const user = useQuery(api.users.viewer);
  if (!user) return <PageSkeleton />;
  return (
    <div className="page-wide space-y-8">
      <Greeting name={user.firstName || user.name} />
      <OrganizerOverview canCreate={access?.canCreateEvents ?? false} />
    </div>
  );
}

function Greeting({ name }: { name?: string }) {
  const { t } = useTranslation('dashboard');
  return (
    <div className="space-y-3">
      <PageHeader title={name ? t('greeting', { name }) : t('greetingAnonymous')} />
      <DemoNotice />
    </div>
  );
}

/** The banner of the landing page would push the page under the sidebar */
function DemoNotice() {
  const { t } = useTranslation();
  const { isDemoMode } = useFeatureFlags();
  return isDemoMode && <Notice variant="warning">{t('header.demoMode')}</Notice>;
}

/**
 * What the seller does next, big, with the one button for it; below it the way through the
 * bazaar and the bazaars they joined.
 */
function SellerOverview({ name }: { name?: string }) {
  const { t } = useTranslation('dashboard');
  const { isSingle } = useInstanceConfig();
  const registered = useQuery(api.events.getMyRegisteredEvents, { includePast: true });
  const [printing, setPrinting] = useState(false);
  const products = useQuery(api.products.getMyProducts);
  const sales = useQuery(api.purchases.getMySales, {});
  const applications = useQueryResult(api.eventApplications.getMyApplications, {});

  const upcoming = upcomingFirst(registered);
  // Over, but the money or the leftovers are still there: that comes before the next one,
  // unless that one is already close or there is nothing to do but wait
  const open = toCollect(registered, sales, products, Date.now());
  const nextIsFirst =
    !!upcoming[0] && (open?.kind === 'onTheWay' || isNear(upcoming[0], Date.now()));
  const waiting = nextIsFirst ? undefined : open;
  const next = waiting ? waiting.event : upcoming[0];
  // Where the bazaar also pays to an account: whether the seller chose already
  const payout = useOptionalQuery(
    api.payouts.getMine,
    waiting && waiting.kind === 'money' && waiting.bankTransfer
      ? { eventId: waiting.event._id }
      : 'skip'
  );
  const now = useNowPassing([next?.startDate, next?.endDate]);
  const moment = useEventMoment(next ?? { startDate: 0, endDate: 0 }, now);

  if (registered === undefined || (!next && applications.loading)) {
    return (
      <Loading>
        <Skeleton className="h-48 rounded-xl" />
      </Loading>
    );
  }
  // Sold ones were announced as well: they must not read as "no items yet"
  const there = next
    ? (products ?? []).filter((product) => product.eventIds?.includes(next._id))
    : [];
  const count = there.length;
  // Printed already: what is left to do is to bring the items
  const unprinted = there.filter(labelMissing).length;
  const teamPrints = there.some((item) => item.teamPrints);
  const seller = next ? sales?.find((group) => group.event._id === next._id) : undefined;
  const started = !!next && next.startDate <= Date.now();
  // The team has all of it: nothing left to bring
  const handedIn =
    count > 0 &&
    there.every(
      (item) => item.sold || (item.eventStatus !== undefined && item.eventStatus !== 'announced')
    );
  // The next drop-off, after all of them the last one
  const dropoffs = next ? sellerDates(next, 'dropoff') : [];
  const dropoff = dropoffs.find((date) => (date.end ?? date.start) > Date.now()) ?? dropoffs.at(-1);
  const pickups = next ? sellerDates(next, 'pickup') : [];
  const pickup = pickups.find((date) => (date.end ?? date.start) > Date.now());
  const pickupText = pickup
    ? t('steps.pickup', { date: whenAndWhere(pickup) })
    : t(pickups.length > 0 ? 'steps.pickupOver' : 'steps.pickupUnknown');
  // The account is chosen, or the choice is still open: no trip to the table for the money
  const byBank = waiting && waiting.kind === 'money' && payout && payout.method !== 'cash';
  const waitingTitle =
    waiting &&
    {
      fee: t('steps.payFee'),
      items: t('steps.collectItems'),
      onTheWay: t('steps.onTheWay'),
      money: t(
        byBank ? 'steps.payoutOpen' : waiting.leftovers ? 'steps.collect' : 'steps.collectMoney'
      ),
    }[waiting.kind];
  // The transfer needs no trip, but leftovers do
  const needsPickup = waiting && (waiting.leftovers || (waiting.kind !== 'onTheWay' && !byBank));
  // Sellers stand at their items: they set up instead of handing in (#299)
  const direct = !!next && resolveEventFeatures(next).directSale;

  // No place yet, but the seller has done their part: they wait for the team (#486)
  const applied = next
    ? undefined
    : (['open', 'waiting'] as const).flatMap((status) => {
        const entry = applications.value?.find((candidate) => candidate.status === status);
        return entry ? [{ ...entry, status }] : [];
      })[0];

  // The way through a bazaar; the first open step is the one to do now
  const steps: NextStep[] = [
    {
      id: 'register',
      icon: Search,
      title: t(
        next ? 'steps.registered' : applied ? `steps.applied.${applied.status}` : 'steps.register'
      ),
      short: t('steps.short.register'),
      text: next
        ? seller?.sellerNumber !== undefined
          ? t('nextBazaar.sellerNumber', { number: seller.sellerNumber })
          : undefined
        : applied
          ? t(`steps.appliedText.${applied.status}`, { event: applied.event.title })
          : isSingle
            ? t('nextBazaar.noneSingle')
            : t('nextBazaar.none'),
      to: next ? undefined : applied ? `/public-events/${applied.event._id}` : '/browse-events',
      done: !!next,
    },
    {
      id: 'products',
      icon: Package,
      title: t('steps.products'),
      short: t('steps.short.products'),
      text: count > 0 ? t('nextBazaar.products', { count }) : t('nextBazaar.noProducts'),
      to: count > 0 ? '/my-products' : '/products/new',
      state: count > 0 ? { filterEvent: next?._id } : undefined,
      done: count > 0 || !!waiting,
    },
    {
      id: 'labels',
      icon: Printer,
      title:
        unprinted > 0
          ? t('steps.labels', { count: unprinted })
          : t(direct ? 'steps.labelsDirect' : 'steps.handIn'),
      short: t('steps.short.labels'),
      text: [
        teamPrints && t('steps.teamPrints'),
        dropoff
          ? t(direct ? 'steps.setup' : 'steps.dropoff', { date: whenAndWhere(dropoff) })
          : t(direct ? 'steps.labelsTextDirect' : 'steps.labelsText'),
      ]
        .filter(Boolean)
        .join(' · '),
      to: '/my-products',
      state: next ? { filterEvent: next._id } : undefined,
      // Only with items there was something to hand in
      done: (started && count > 0) || handedIn || !!waiting,
    },
    {
      id: 'payout',
      icon: Receipt,
      title:
        waitingTitle ??
        t(
          count === 0 || (!started && !handedIn)
            ? direct
              ? 'steps.payoutDirect'
              : 'steps.payout'
            : started
              ? 'steps.onSale'
              : 'steps.allHandedIn'
        ),
      short: t(
        waiting
          ? waiting.kind === 'fee'
            ? 'steps.short.fee'
            : waiting.kind === 'items'
              ? 'steps.short.pickup'
              : 'steps.short.money'
          : 'steps.short.payout'
      ),
      text: [
        salesSummary(seller ? [seller] : [], t),
        seller?.paid && t('nextBazaar.paid'),
        next &&
          handedIn &&
          !started &&
          t('steps.saleFrom', { date: formatDateTimeDE(next.startDate) }),
        // A fee is paid at the table, but nobody has to come for anything then
        needsPickup && (pickup || waiting.kind !== 'fee' || waiting.leftovers) && pickupText,
      ]
        .filter(Boolean)
        .join(' · '),
      to:
        waiting?.kind === 'items'
          ? myBazaarPath(waiting.event._id)
          : next && seller
            ? `/my-sales#${next._id}`
            : '/my-sales',
      done: !!seller?.paid,
    },
  ];
  const current = next ? steps.find((step) => !step.done) : steps[0];
  if (current) current.current = true;
  const nothingSold = !waiting && !seller?.items.length;
  // The one button of the card: what the step due now asks for
  const nextAction: Record<string, string> = {
    register: t(applied ? 'steps.action.applied' : 'steps.action.register'),
    products: count > 0 ? t('steps.action.moreProducts') : t('steps.action.products'),
    labels: t('steps.action.handIn'),
    payout: t(
      waiting
        ? byBank && !payout.method && !payout.locked
          ? 'steps.action.choosePayout'
          : 'steps.action.collect'
        : !started
          ? 'steps.action.toBazaar'
          : nothingSold
            ? 'steps.action.myItems'
            : 'steps.action.payout'
    ),
  };
  // The labels right here, without a stop at the items
  const toPrint = current?.id === 'labels' && unprinted > 0;
  const currentTo =
    next && (current?.id === 'labels' || (current?.id === 'payout' && !waiting && !started))
      ? myBazaarPath(next._id)
      : current?.id === 'payout' && nothingSold
        ? '/my-products'
        : current?.to;
  const currentState =
    current?.id === 'payout' && nothingSold && next ? { filterEvent: next._id } : current?.state;

  return (
    <>
      <PageBand
        data-testid="next-step"
        eyebrow={
          next
            ? `${moment} · ${next.title}`
            : name
              ? t('greeting', { name })
              : t('greetingAnonymous')
        }
        title={current?.title ?? t('steps.allDone')}
        text={current?.text}
        actions={
          current &&
          currentTo && (
            <>
              {toPrint ? (
                <Button size="lg" onClick={() => setPrinting(true)}>
                  <Printer /> {t('steps.action.labels')}
                </Button>
              ) : (
                <Button asChild size="lg">
                  <Link to={currentTo} state={currentState}>
                    {nextAction[current.id]}
                    <ArrowRight />
                  </Link>
                </Button>
              )}
              {current.id === 'labels' && !started && (
                <Button asChild size="lg" variant="band">
                  <Link to="/products/new">
                    <Plus /> {t('steps.action.anotherProduct')}
                  </Link>
                </Button>
              )}
            </>
          )
        }
      />
      {printing && next && (
        <LabelPrintDialog
          open
          onOpenChange={setPrinting}
          events={[next]}
          products={there}
          eventId={next._id}
        />
      )}
      {/* The last bazaar is not forgotten while the next one is due */}
      {open && !waiting && (
        <Notice
          icon={Receipt}
          data-testid="still-open"
          title={t(`stillOpen.${open.kind}`, {
            amount: formatPrice(open.amount),
            event: open.event.title,
          })}
          action={
            <Button asChild size="sm" variant="outline">
              <Link
                to={
                  open.kind === 'items'
                    ? myBazaarPath(open.event._id)
                    : `/my-sales#${open.event._id}`
                }
              >
                {t(open.kind === 'items' ? 'steps.action.toBazaar' : 'steps.action.collect')}
              </Link>
            </Button>
          }
        />
      )}
      {/* Prices may come down now: only for those with items there */}
      {upcoming
        .filter((event) => products?.some((item) => item.eventIds?.includes(event._id)))
        .map((event) => (
          <DiscountPhase key={event._id} event={event} forSeller />
        ))}
      <BazaarRoadmap steps={steps} label={t('steps.title')} nowLabel={t('steps.now')} />
      {/* Each bazaar with its news, items and labels; finding one is its own page */}
      <MyBazaars />
    </>
  );
}

/** "14.03.2026, 16:00–18:00 (Turnhalle)" */
function whenAndWhere({ start, end, place }: { start: number; end?: number; place?: string }) {
  const range = formatBerlinRange(start, end, currentLocale());
  return place ? `${range} (${place})` : range;
}

/**
 * Everything of the organizer's events in one place (the former "Meine Events"): the
 * chosen event big, the other upcoming ones to choose from, the past ones folded away.
 */
function OrganizerOverview({ canCreate }: { canCreate: boolean }) {
  const { t } = useTranslation('dashboard');
  const navigate = useNavigate();
  useMarkNoticesSeen('events');
  const events = useQuery(api.events.getMyEvents, { includePast: true });
  const draft = useQuery(api.events.getMyEventDraft, {});
  const roles = useQuery(
    api.eventRoles.getMyRolesForEvents,
    events ? { eventIds: events.map((event) => event._id) } : 'skip'
  );
  const selectedId = useSelectedEventId();
  const [showAll, setShowAll] = useState(false);
  const [showPast, setShowPast] = useState(false);

  if (!events) {
    return (
      <Loading className="space-y-8">
        <Skeleton className="h-48 rounded-xl" />
        <ListSkeleton rows={3} />
      </Loading>
    );
  }
  const isHelper = (event: Doc<'events'>) => {
    const own = roles?.find((entry) => entry.eventId === event._id)?.roles ?? [];
    return own.includes('coorganizer') && !own.includes('organizer');
  };
  const selected = selectedOrCurrent(events, selectedId);
  const now = Date.now();
  const others = events.filter((event) => event._id !== selected?._id);
  const upcoming = upcomingFirst(others);
  const past = others
    .filter((event) => event.endDate < now)
    .sort((a, b) => b.startDate - a.startDate);
  const shownUpcoming = showAll ? upcoming : upcoming.slice(0, VISIBLE_UPCOMING);

  // Opening a bazaar also makes it the chosen one (ResponsiveSidebar)
  const open = (event: Doc<'events'>) => navigate(`/events/view/${event._id}`);

  const createButton = canCreate && (
    <Button
      // One yellow button: the draft first, then the chosen bazaar while it is not over
      variant={draft || (selected && selected.endDate >= now) ? 'outline' : 'default'}
      onClick={() => navigate('/events/new')}
      data-onboarding-id="my-events-new-event-button"
    >
      <CalendarPlus className="mr-2 h-4 w-4" />
      {t('myEvents.new', { ns: 'organizer' })}
    </Button>
  );

  // The bazaar being prepared comes first: it is the one thing still to finish
  const draftCard = draft && (
    <DraftCard
      title={eventDraftTitle(draft.draft)}
      savedAt={draft.updatedAt}
      onContinue={() => navigate('/events/new')}
    />
  );

  if (!selected) {
    return draftCard ? (
      draftCard
    ) : (
      // The first bazaar: what organizing means here, not "nothing found"
      <EmptyState
        icon={CalendarPlus}
        title={t('myEvents.firstTitle', { ns: 'organizer' })}
        text={t('myEvents.firstText', { ns: 'organizer' })}
      >
        {createButton}
      </EmptyState>
    );
  }

  return (
    <>
      {draftCard}
      <BazaarHero
        testId="current-event"
        to={`/events/view/${selected._id}`}
        event={selected}
        label={t('organizer.current')}
        badges={
          <>
            <EventApprovalBadge event={selected} onlyOpen />
            <EventPublicationBadge event={selected} />
            {isHelper(selected) && (
              <Badge variant="outline">{t('myEvents.helper', { ns: 'organizer' })}</Badge>
            )}
          </>
        }
        note={<ApprovalNote event={selected} />}
        actions={
          <Button
            variant={!draft && selected.endDate >= now ? 'default' : 'outline'}
            onClick={() => navigate(`/events/view/${selected._id}`)}
          >
            {t('myEvents.open', { ns: 'organizer' })}
          </Button>
        }
      />

      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="text-lg font-semibold">{t('organizer.later')}</h2>
          {createButton}
        </div>
        {upcoming.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('organizer.none')}</p>
        ) : (
          <EventList events={shownUpcoming} isHelper={isHelper} onOpen={open} />
        )}
        {upcoming.length > VISIBLE_UPCOMING && (
          <Button variant="ghost" size="sm" onClick={() => setShowAll((open) => !open)}>
            <ChevronDown
              className={`mr-2 h-4 w-4 transition-transform ${showAll ? 'rotate-180' : ''}`}
            />
            {showAll ? t('organizer.showLess') : t('organizer.showAll', { count: upcoming.length })}
          </Button>
        )}
      </section>

      {past.length > 0 && (
        <section className="space-y-3">
          <Button
            variant="ghost"
            className="px-0 text-lg font-semibold hover:bg-transparent"
            aria-expanded={showPast}
            onClick={() => setShowPast((open) => !open)}
          >
            <ChevronDown
              className={`mr-2 h-5 w-5 transition-transform ${showPast ? 'rotate-180' : ''}`}
            />
            {t('organizer.past', { count: past.length })}
          </Button>
          {showPast && <EventList events={past} isHelper={isHelper} onOpen={open} />}
        </section>
      )}
    </>
  );
}

/** A bazaar saved half way through the creation wizard (#257). */
function DraftCard({
  title,
  savedAt,
  onContinue,
}: {
  title?: string;
  savedAt: number;
  onContinue: () => void;
}) {
  const { t } = useTranslation('organizer');
  return (
    <Card data-testid="event-draft" className="border-dashed">
      <CardContent className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <FilePen className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium break-words">{title ?? t('myEvents.draftUntitled')}</p>
              <Badge variant="secondary">{t('myEvents.draft')}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {t('myEvents.draftSaved', { date: formatDateTimeDE(savedAt) })}
            </p>
          </div>
        </div>
        <Button className="shrink-0" onClick={onContinue}>
          {t('myEvents.draftContinue')}
        </Button>
      </CardContent>
    </Card>
  );
}

/** Upcoming events shown before "show all" */
const VISIBLE_UPCOMING = 3;

function EventList({
  events,
  isHelper,
  onOpen,
}: {
  events: Doc<'events'>[];
  isHelper: (event: Doc<'events'>) => boolean;
  onOpen: (event: Doc<'events'>) => void;
}) {
  const { t } = useTranslation('dashboard');
  return (
    <Card>
      <CardContent className="py-2">
        <ul className="divide-y">
          {events.map((event) => (
            <li
              key={event._id}
              className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
            >
              <div className="min-w-0 space-y-1">
                <p className="font-medium break-words">{event.title}</p>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <span>{formatDateRangeDE(event.startDate, event.endDate)}</span>
                  <EventPhaseBadge event={event} />
                  <EventApprovalBadge event={event} onlyOpen />
                  <EventPublicationBadge event={event} />
                  {isHelper(event) && (
                    <Badge variant="outline">{t('myEvents.helper', { ns: 'organizer' })}</Badge>
                  )}
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="shrink-0"
                onClick={() => onOpen(event)}
              >
                {t('organizer.open')}
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function ApprovalNote({ event }: { event: Doc<'events'> }) {
  const { t } = useTranslation('dashboard');
  const approval = eventApproval(event);
  if (approval === 'rejected' && event.rejectionReason) {
    return (
      <Notice variant="destructive" title={t('myEvents.rejected', { ns: 'organizer' })}>
        <span className="whitespace-pre-line">{event.rejectionReason}</span>
      </Notice>
    );
  }
  if (approval === 'pending') {
    return <Notice>{t('myEvents.reviewing', { ns: 'organizer' })}</Notice>;
  }
  return null;
}

/** Not over yet, the next one first. */
function upcomingFirst(events: Doc<'events'>[] | undefined): Doc<'events'>[] {
  const now = Date.now();
  return (events ?? [])
    .filter((event) => event.endDate >= now)
    .sort((a, b) => a.startDate - b.startDate);
}

type SalesGroup = FunctionReturnType<typeof api.purchases.getMySales>[number];

/** The sales of the bazaar on the card only: sales of other bazaars do not belong there */
function salesSummary(sales: SalesGroup[], t: TFunction<'dashboard'>): string {
  const sold = sales.reduce((sum, group) => sum + group.items.length, 0);
  const payout = sales.reduce((sum, group) => sum + group.totals.payout, 0);
  // Fees with nothing sold yet, e.g. the intake fee: still owed
  if (sold === 0 && payout < 0) return t('seller.noSalesFees', { fees: formatPrice(-payout) });
  if (sold === 0) return t('seller.noSales');
  // Fees above the takings: the seller owes the difference, not a payout below zero
  if (payout < 0) return t('seller.salesFees', { count: sold, fees: formatPrice(-payout) });
  return t('seller.sales', { count: sold, payout: formatPrice(payout) });
}

/** The next bazaar with its cover picture, full title, date and place. */
function BazaarHero({
  event,
  label,
  badges,
  note,
  actions,
  footer,
  testId,
  to,
}: {
  event: Doc<'events'>;
  label: string;
  badges?: ReactNode;
  /** E.g. why the event was rejected */
  note?: ReactNode;
  actions: ReactNode;
  footer?: ReactNode;
  testId?: string;
  /** The whole card opens this page (#299); buttons and links on it keep their own */
  to?: string;
}) {
  // A picture that does not load leaves no empty box (e.g. a deleted file)
  const [failedImage, setFailedImage] = useState<string | null>(null);
  return (
    <Card
      className={cn(
        'overflow-hidden sm:flex',
        to &&
          'relative transition-shadow hover:shadow-md hover:border-primary/40 has-[[data-card-link]:focus-visible]:ring-2 has-[[data-card-link]:focus-visible]:ring-ring has-[[data-card-link]:focus-visible]:ring-offset-2'
      )}
      data-testid={testId}
    >
      {event.coverImage && event.coverImage !== failedImage && (
        <StorageImage
          storageId={event.coverImage}
          sizes="(min-width: 640px) 40vw, 100vw"
          alt=""
          className="h-40 w-full object-cover sm:h-auto sm:w-2/5 sm:min-h-52"
          onError={() => setFailedImage(event.coverImage ?? null)}
        />
      )}
      <CardContent className="min-w-0 flex-1 space-y-3 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{label}</span>
          <EventPhaseBadge event={event} />
          {badges}
        </div>
        {/* Full title: long names of bazaars wrap instead of being cut off */}
        <h2 className="text-xl font-semibold break-words sm:text-2xl">
          {to ? (
            <Link
              to={to}
              data-card-link
              className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
            >
              {event.title}
            </Link>
          ) : (
            event.title
          )}
        </h2>
        <div className="space-y-1 text-sm text-muted-foreground">
          {/* Icons at the first line, also where the address takes several */}
          <span className="flex items-start gap-2">
            <Calendar className="mt-0.5 h-4 w-4 shrink-0" />
            {formatDateRangeDE(event.startDate, event.endDate)}
          </span>
          {event.location && (
            <span className="flex items-start gap-2 min-w-0">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="break-words">{formatEventPlace(event)}</span>
            </span>
          )}
        </div>
        {note}
        <div className="relative z-10 flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap">
          {actions}
        </div>
        {footer && <p className="text-sm">{footer}</p>}
      </CardContent>
    </Card>
  );
}
