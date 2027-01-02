import { ConfirmDialog } from '../../../components/ui/confirm-dialog';
import { OfflineReadyCard } from './dashboard/components/OfflineReadyCard';
import { type NextStep } from '../../../components/ui/next-steps';
import { intakeStart } from '../../../lib/intakeTime';
import {
  figuresPhase,
  organizerStepStates,
  beforeSteps,
  stepFigures,
  stepsAllowed,
  type OrganizerStep,
} from '../../../lib/nextSteps';
import { headcount } from '../../../lib/headcount';
import { BazaarRoadmap } from '../../../components/ui/bazaar-roadmap';
import { OverviewBand } from './dashboard/components/OverviewBand';
import { OwnShifts } from './dashboard/components/OwnShifts';
import { OverviewTasks } from './dashboard/components/OverviewTasks';
import { ClosingCard, RegistersCard, RegistrationCard } from './dashboard/components/OverviewAside';
import { ResultTable } from './dashboard/components/ResultTable';
import { DiscountPhase } from '../../../components/events/DiscountPhase';
import { PublicationNotice } from '../../../components/events/PublicationNotice';
import {
  Banknote,
  HandHeart,
  Megaphone,
  PackageCheck,
  ShoppingCart,
  Users,
  XCircle,
} from 'lucide-react';
import { Notice } from '../../../components/ui/notice';
import { Button } from '../../../components/ui/button';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useOptionalQuery, useQuery } from '../../../lib/api/react';
import { useEventAccess } from '../../../hooks/useEventAccess';
import { useNowPassing } from '../../../hooks/useNowPassing';
import { eventApproval } from '../../../lib/eventApproval';
import { api } from '../../../lib/api/functions';
import type { Id } from '../../../lib/api/types';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert';
import { toast } from 'sonner';
import { AdminEventBanner } from '../../../components/moderation/AdminEventBanner';
import { ModerationNotice } from '../../../components/moderation/ModerationNotice';
import { Trans, useTranslation } from 'react-i18next';
import { PageSkeleton } from '../../../components/ui/loading';
import { EventNotFound } from '../../../components/events/EventNotFound';
import { dueShift, ownTasks } from '../../../shared/volunteers';
import { HELPER_PERMISSIONS, type HelperPermission } from '../../../shared/constants';

/** What the helper may do here, so nobody has to try it out (#481) */
function OwnRights({ can }: { can: (permission: HelperPermission) => boolean }) {
  const { t } = useTranslation('organizer');
  const own = HELPER_PERMISSIONS.filter(can);
  return (
    <Notice icon={HandHeart} title={t('team.rightsTitle')}>
      {own.length === HELPER_PERMISSIONS.length
        ? t('team.rightsAll')
        : own.length === 0
          ? t('team.rightsNone')
          : t('team.rights', {
              rights: own.map((right) => t(`sellers.roleShort.${right}`)).join(', '),
            })}
    </Notice>
  );
}

export function EventManagementDashboard() {
  const { t } = useTranslation(['organizer', 'events', 'volunteers']);
  // Hooks
  const params = useParams();
  const eventId = params.eventId as Id<'events'>;

  const navigate = useNavigate();

  const { isLoading, canManage, canLead, isAdmin, can } = useEventAccess(eventId);

  const overview = useQuery(api.insights.getOverview, canManage ? { eventId } : 'skip');
  const event = useQuery(api.events.getEvent, { id: eventId });
  const summary = useOptionalQuery(
    api.events.getEventFinancialSummary,
    event && event.endDate < Date.now() && can('cashSummary') ? { eventId } : 'skip'
  );
  // Who leads the bazaar has the whole plan; who helps wants to know their own shifts
  const plan = useOptionalQuery(
    api.volunteers.plan,
    canManage && !canLead && event?.features?.volunteerPlan ? { eventId, roster: false } : 'skip'
  );
  const shifts = ownTasks(plan);
  // The figures and the due step change with these times, without a reload
  const now = useNowPassing([
    event && intakeStart(event),
    event?.startDate,
    event && event.endDate + 1,
    ...shifts.flatMap(({ task }) => [task.starts, task.ends]),
  ]);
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

  if (!event || !overview) {
    return <PageSkeleton />;
  }

  // The way through the bazaar: what is done, and what is due now
  const base = `/events/view/${eventId}`;
  const { items } = overview;
  const { promoted, sellers, toSettle, settled, products, waiting, missingHelpers } =
    stepFigures(overview);
  const phase = figuresPhase(event, now);
  // Helpers get the way only to what the organizer allows them (#481)
  const allowed = stepsAllowed(canLead, can);
  const state = organizerStepStates({
    now,
    startDate: event.startDate,
    endDate: event.endDate,
    intakeStarts: intakeStart(event),
    ...stepFigures(overview),
    allowed,
  });
  const steps: NextStep[] = [
    {
      id: 'promote',
      icon: Megaphone,
      title: t('dashboard.steps.promote'),
      text: promoted ? t('dashboard.steps.promoteDone') : t('dashboard.steps.promoteText'),
      to: allowed.promote ? `${base}/promo` : undefined,
      ...state.promote,
    },
    {
      id: 'sellers',
      icon: Users,
      title: t('dashboard.steps.sellers'),
      text: headcount(t, sellers, overview.helpers),
      // Everyone in the team may look at the list
      to: `${base}/sellers`,
      ...state.sellers,
    },
    ...(event.features?.volunteerPlan && canLead
      ? [
          {
            id: 'helpers',
            icon: HandHeart,
            title: t('dashboard.steps.helpers'),
            text:
              missingHelpers > 0
                ? t('dashboard.steps.helpersMissing', { count: missingHelpers })
                : t('dashboard.steps.helpersDone'),
            to: `${base}/volunteers`,
            ...state.helpers,
          },
        ]
      : []),
    {
      id: 'intake',
      icon: PackageCheck,
      title: t('dashboard.steps.intake'),
      text:
        waiting > 0 && event.endDate > now
          ? t('dashboard.steps.intakeWaiting', { count: waiting })
          : t('dashboard.steps.intakeText', { count: products }),
      to: allowed.intake ? `${base}/intake` : undefined,
      ...state.intake,
    },
    {
      id: 'sale',
      icon: ShoppingCart,
      title: t('dashboard.steps.sale'),
      text: t('dashboard.steps.saleText', { sold: items.sold, total: products }),
      progress: products > 0 ? items.sold / products : undefined,
      to: allowed.sale ? `${base}/checkout` : undefined,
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
      to: allowed.settle ? `${base}/settle` : undefined,
      ...state.settle,
    },
  ];

  const first = beforeSteps(event, now, canLead);
  if (first) for (const step of steps) step.current = false;
  // One step at most is due now: the card shows it with its button
  const current = steps.find((step) => step.current);
  // Steps before the current one that are still open: easy to forget once the bazaar runs
  // Nothing due for this helper before the end: what is open then still lies ahead
  const currentIndex = current ? steps.indexOf(current) : event.endDate < now ? steps.length : 0;
  const leftBehind = steps.filter(
    (step, index) =>
      index < currentIndex && !step.done && allowed[step.id as OrganizerStep] && !step.lapsed
  );
  const approval = eventApproval(event);
  const isRejected = approval === 'rejected';
  // Nobody finds it yet: publishing comes before all the steps
  const unpublished = first === 'unpublished';
  const canRequestReview = isRejected && canLead;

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

  const resubmit = canRequestReview && (
    <ConfirmDialog
      open={resubmitOpen}
      onOpenChange={setResubmitOpen}
      trigger={
        <Button variant="band" size="lg">
          {t('dashboard.resubmit')}
        </Button>
      }
      title={t('dashboard.resubmitTitle')}
      description={t('dashboard.resubmitText')}
      confirmLabel={isResubmitting ? t('dashboard.sending') : t('dashboard.resubmitConfirm')}
      onConfirm={handleRequestReview}
      disabled={isResubmitting}
    />
  );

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
        {isRejected && first !== 'rejected' && (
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
              </div>
            </AlertDescription>
          </Alert>
        )}
        {!unpublished && (
          <PublicationNotice event={event} canLead={canLead} reviews={isAdmin} className="mb-6" />
        )}

        <div className="space-y-8">
          {unpublished ? (
            <PublicationNotice event={event} canLead reviews={isAdmin} band />
          ) : (
            <OverviewBand
              event={event}
              now={now}
              phase={phase}
              overview={overview}
              first={first}
              step={current?.id as OrganizerStep | undefined}
              resubmit={resubmit}
              shift={dueShift(shifts, now)}
              canLead={canLead}
              can={can}
            />
          )}
          {!canLead && <OwnRights can={can} />}
          <DiscountPhase event={event} />
          <BazaarRoadmap
            steps={steps}
            label={t('dashboard.steps.title')}
            nowLabel={t('dashboard.next.now')}
          />
          <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,21rem)]">
            <div className="min-w-0 space-y-8 empty:hidden">
              {phase === 'wrapUp' && summary && (
                <ResultTable summary={summary} title={t('result.title')} />
              )}
              <OverviewTasks
                event={event}
                now={now}
                phase={phase}
                overview={overview}
                step={current?.id as OrganizerStep | undefined}
                leftBehind={leftBehind.map(({ id, icon, title, text, to }) => ({
                  id,
                  icon,
                  title: String(title),
                  text: text ? String(text) : undefined,
                  to: to!,
                }))}
                canLead={canLead}
                can={can}
              />
            </div>
            <div className="min-w-0 space-y-8">
              {shifts.length > 0 && <OwnShifts shifts={shifts} />}
              {phase === 'sale' && can('cashSummary') && <RegistersCard eventId={eventId} />}
              {phase !== 'wrapUp' && phase !== 'sale' && canLead && (
                <RegistrationCard event={event} now={now} overview={overview} />
              )}
              {phase === 'wrapUp' && canLead && (
                <ClosingCard
                  eventId={eventId}
                  title={event.title}
                  // Without anything left the band offers it already
                  again={!!current || items.available > items.released}
                  cash={can('cashSummary')}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
