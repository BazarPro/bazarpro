import type { ProductWithStatus } from './dashboard/components/inventoryTypes';
import { ConfirmDialog } from '../../../components/ui/confirm-dialog';
import { OfflineReadyCard } from './dashboard/components/OfflineReadyCard';
import { type NextStep } from '../../../components/ui/next-steps';
import { organizerStepStates, settlementProgress } from '../../../lib/nextSteps';
import { BazaarJourney } from '../../../components/ui/bazaar-roadmap';
import { StatStrip, StatTile } from '../../../components/ui/stat-tile';
import { ImageWithFallback } from '../../../components/ui/image-with-fallback';
import { EventPhaseBadge } from '../../../components/events/EventPhaseBadge';
import { PublicationNotice } from '../../../components/events/PublicationNotice';
import { EventShareActions } from '../../../components/events/EventShareActions';
import {
  Banknote,
  Calendar,
  CalendarPlus,
  ChevronRight,
  MapPin,
  HandHeart,
  Megaphone,
  PackageCheck,
  ShoppingCart,
  Users,
  XCircle,
} from 'lucide-react';
import { ApplicationsBar } from '../../../components/applications/ApplicationsBar';
import { RegularsBar } from '../../../components/regulars/RegularsBar';
import { Notice } from '../../../components/ui/notice';
import { Button } from '../../../components/ui/button';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '../../../lib/api/react';
import { useEventAccess } from '../../../hooks/useEventAccess';
import { eventApproval } from '../../../lib/eventApproval';
import { api } from '../../../lib/api/functions';
import type { Id } from '../../../lib/api/types';
import { formatDateRangeDE, formatPrice } from '../../../lib/utils';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert';
import { toast } from 'sonner';
import { AdminEventBanner } from '../../../components/moderation/AdminEventBanner';
import { ModerationNotice } from '../../../components/moderation/ModerationNotice';
import { Trans, useTranslation } from 'react-i18next';
import { PageSkeleton } from '../../../components/ui/loading';
import { EventNotFound } from '../../../components/events/EventNotFound';
import { staffing } from '../../../shared/volunteers';
import { formatEventPlace } from '../../../shared/eventJsonLd';

export function EventManagementDashboard() {
  const { t } = useTranslation(['organizer', 'events']);
  // Hooks
  const params = useParams();
  const eventId = params.eventId as Id<'events'>;

  const navigate = useNavigate();

  const { isLoading, canManage, canLead } = useEventAccess(eventId);

  const products = useQuery(
    api.eventProducts.getProductsForEventManagement,
    canManage ? { eventId: eventId } : 'skip'
  ) as ProductWithStatus[] | undefined;
  const vendors = useQuery(
    api.eventRoles.getVendorsForEvent,
    canManage ? { eventId: eventId } : 'skip'
  );
  const event = useQuery(api.events.getEvent, { id: eventId });
  const promo = useQuery(api.promos.getPromo, canManage ? { eventId } : 'skip');
  const plan = useQuery(api.volunteers.plan, canLead ? { eventId, roster: false } : 'skip');
  const requestReview = useMutation(api.events.requestEventReviewForOrganizer);
  const [resubmitOpen, setResubmitOpen] = useState(false);
  const [isResubmitting, setIsResubmitting] = useState(false);

  useEffect(() => {
    if (!isLoading && !canManage) {
      navigate('/', { replace: true });
    }
  }, [isLoading, canManage, navigate]);

  if (isLoading || !canManage) {
    return <PageSkeleton />;
  }

  if (event === null) {
    return <EventNotFound />;
  }

  if (!event || !products || !vendors) {
    return <PageSkeleton />;
  }

  // What buyers paid: discounts and negotiated prices count, not the list price
  const totalRevenue = products
    .filter((p) => p.status === 'sold')
    .reduce((sum, p) => sum + (p.sale?.totalAmount ?? p.price), 0);

  // The way through the bazaar: what is done, and what is due now
  const now = Date.now();
  const waiting = products.filter((p) => p.status === 'announced').length;
  const sold = products.filter((p) => p.status === 'sold').length;
  const { toSettle, settled } = settlementProgress(vendors);
  const base = `/events/view/${eventId}`;
  const promoted = !!promo;
  const state = organizerStepStates({
    now,
    startDate: event.startDate,
    endDate: event.endDate,
    promoted,
    sellers: vendors.length,
    toSettle,
    settled,
    products: products.length,
    waiting,
  });
  const steps: NextStep[] = [
    {
      id: 'promote',
      icon: Megaphone,
      title: t('dashboard.steps.promote'),
      text: promoted ? t('dashboard.steps.promoteDone') : t('dashboard.steps.promoteText'),
      to: `${base}/promo`,
      ...state.promote,
    },
    {
      id: 'sellers',
      icon: Users,
      title: t('dashboard.steps.sellers'),
      text: t('dashboard.steps.sellersText', { count: vendors.length }),
      to: `${base}/sellers`,
      ...state.sellers,
    },
    {
      id: 'intake',
      icon: PackageCheck,
      title: t('dashboard.steps.intake'),
      text:
        waiting > 0
          ? t('dashboard.steps.intakeWaiting', { count: waiting })
          : t('dashboard.steps.intakeText', { count: products.length }),
      to: `${base}/products?tab=announced`,
      ...state.intake,
    },
    {
      id: 'sale',
      icon: ShoppingCart,
      title: t('dashboard.steps.sale'),
      // The revenue stands in its tile below
      text: t('dashboard.steps.saleText', { sold, total: products.length }),
      progress: products.length > 0 ? sold / products.length : undefined,
      to: `${base}/checkout`,
      ...state.sale,
    },
    {
      id: 'settle',
      icon: Banknote,
      title: t('dashboard.steps.settle'),
      text:
        toSettle > 0
          ? t('dashboard.steps.settleText', { settled, total: toSettle })
          : t('dashboard.steps.settleNothing'),
      progress: toSettle > 0 ? settled / toSettle : undefined,
      to: `${base}/cash`,
      ...state.settle,
    },
  ];

  // One step at most is due now: the card shows it with its button
  const current = steps.find((step) => step.current);
  // Steps before the current one that are still open: easy to forget once the bazaar runs
  const currentIndex = current ? steps.indexOf(current) : steps.length;
  const leftBehind = steps.filter(
    (step, index) => index < currentIndex && !step.done && step.to && !step.lapsed
  );
  // Figures the card above already names are left out of the tiles below: not twice
  const inCard = new Set([current?.id, ...leftBehind.map((step) => step.id)]);
  const nextAction: Record<string, string> = {
    promote: t('dashboard.next.promote'),
    sellers: t('dashboard.next.sellers'),
    intake: t('dashboard.next.intake'),
    sale: t('dashboard.next.sale'),
    settle: t('dashboard.next.settle'),
  };

  const helpers = staffing(plan?.tasks ?? []);
  // Free places of shifts that are over are no news
  const helpWanted = staffing(plan?.tasks.filter((task) => task.ends > now) ?? []).free;

  const approval = eventApproval(event);
  const isRejected = approval === 'rejected';
  const canRequestReview = isRejected;

  const handleRequestReview = async () => {
    setIsResubmitting(true);
    try {
      await requestReview({ eventId });
      toast.success(t('dashboard.resubmitted'));
      setResubmitOpen(false);
    } catch {
      toast.error(t('dashboard.resubmitFailed'));
    } finally {
      setIsResubmitting(false);
    }
  };

  return (
    <div>
      <div className="page-wide">
        <AdminEventBanner event={event} />
        {event.moderation && (
          <div className="mb-6">
            <ModerationNotice moderation={event.moderation} target="event" />
          </div>
        )}
        <OfflineReadyCard eventId={eventId} event={event} canRenewKeys={canLead} />
        {isRejected && (
          <Alert variant="destructive" className="mb-6">
            <XCircle className="h-4 w-4" />
            <AlertTitle>{t('dashboard.rejectedTitle')}</AlertTitle>
            <AlertDescription>
              <div className="space-y-4">
                <p>
                  <Trans
                    i18nKey="dashboard.rejectedText"
                    ns="organizer"
                    values={{ reason: event.rejectionReason }}
                    components={{ strong: <strong /> }}
                  />
                </p>
                {canRequestReview && (
                  <ConfirmDialog
                    open={resubmitOpen}
                    onOpenChange={setResubmitOpen}
                    trigger={
                      <Button variant="outline" size="sm">
                        {t('dashboard.resubmit')}
                      </Button>
                    }
                    title={t('dashboard.resubmitTitle')}
                    description={t('dashboard.resubmitText')}
                    confirmLabel={
                      isResubmitting ? t('dashboard.sending') : t('dashboard.resubmitConfirm')
                    }
                    onConfirm={handleRequestReview}
                    disabled={isResubmitting}
                  />
                )}
              </div>
            </AlertDescription>
          </Alert>
        )}
        <PublicationNotice event={event} canLead={canLead} className="mb-6" />

        {/* Which bazaar and where it stands: compact, the next step is what counts here */}
        <header className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:gap-4">
          {/* The picture at the top: a long title or address makes the text tall on phones */}
          <div className="flex min-w-0 flex-1 items-start gap-4 sm:items-center">
            <ImageWithFallback
              alt=""
              storageId={event.coverImage}
              className="size-14 shrink-0 rounded-xl object-cover sm:size-20"
            />
            <div className="min-w-0 space-y-1.5">
              <EventPhaseBadge event={event} />
              <h1 className="text-2xl font-extrabold leading-tight text-balance sm:text-3xl">
                {event.title}
              </h1>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
                <span className="flex items-start gap-1.5">
                  <Calendar className="mt-0.5 size-4 shrink-0" />
                  {formatDateRangeDE(event.startDate, event.endDate)}
                </span>
                <span className="flex min-w-0 items-start gap-1.5 sm:items-center">
                  <MapPin className="mt-0.5 size-4 shrink-0 sm:mt-0" />
                  {/* Phones wrap the full address; wide screens keep it on one line */}
                  <span className="sm:truncate">{formatEventPlace(event)}</span>
                </span>
              </div>
            </div>
          </div>
          <div className="md:self-center">
            <EventShareActions eventId={eventId} title={event.title} />
          </div>
        </header>

        <div className="space-y-4">
          {/* The way through the bazaar and what to do now, in one card */}
          <BazaarJourney
            steps={steps}
            label={t('dashboard.steps.title')}
            nowLabel={t('dashboard.next.now')}
            positionLabel={(position, total) => t('dashboard.next.position', { position, total })}
            action={current ? nextAction[current.id] : null}
            doneText={t('dashboard.next.allDone')}
          >
            {leftBehind.length > 0 && (
              <div className="border-t border-tag/50 pt-4">
                <h3 className="mb-1 font-sans text-sm font-semibold text-muted-foreground">
                  {t('dashboard.next.alsoOpen')}
                </h3>
                <ul>
                  {leftBehind.map((step) => (
                    <li key={step.id}>
                      <Link
                        to={step.to!}
                        className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-tag/20"
                      >
                        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-tag" />
                        <span className="min-w-0 flex-1">
                          <span className="font-medium">{step.title}</span>
                          {step.text && (
                            <span className="block text-sm text-muted-foreground">{step.text}</span>
                          )}
                        </span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </BazaarJourney>
          {canLead && event.endDate >= now && <ApplicationsBar event={event} openOnly />}
          {canLead && event.endDate >= now && (
            <RegularsBar
              eventId={eventId}
              openOnly
              offer={event.startDate > now && !vendors.some((vendor) => !vendor.isHelper)}
            />
          )}
          {canLead && event.endDate < now && (
            <Notice
              icon={CalendarPlus}
              title={t('dashboard.again.title')}
              action={
                <Button asChild variant={current ? 'outline' : 'default'}>
                  <Link to={`/events/new?from=${eventId}`}>{t('dashboard.again.action')}</Link>
                </Button>
              }
            >
              {t('dashboard.again.text')}
            </Notice>
          )}
          <StatStrip
            items={[
              {
                icon: Users,
                label: t('dashboard.sellersTile'),
                value: vendors.length,
                to: `${base}/sellers`,
              },
              {
                icon: PackageCheck,
                label: t('dashboard.products'),
                value: products.length,
                hint:
                  waiting > 0 && !inCard.has('intake')
                    ? t('dashboard.steps.intakeWaiting', { count: waiting })
                    : undefined,
                urgent: waiting > 0 && !inCard.has('intake'),
                to: `${base}/products`,
              },
              {
                icon: Banknote,
                label: t('dashboard.revenue'),
                value: `${formatPrice(totalRevenue)} €`,
                // Without items "0 von 0 verkauft" says nothing
                hint:
                  inCard.has('sale') || products.length === 0
                    ? undefined
                    : t('dashboard.soldOf', { sold, total: products.length }),
                to: `${base}/products?tab=sold`,
              },
            ]}
          />
          {helpers.total > 0 && (
            <StatTile
              icon={HandHeart}
              label={t('dashboard.volunteersTile')}
              value={`${helpers.taken} / ${helpers.total}`}
              hint={helpWanted ? t('events:volunteers.free', { count: helpWanted }) : undefined}
              urgent={helpWanted > 0}
              to={`${base}/volunteers`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
