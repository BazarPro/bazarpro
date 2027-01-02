import { ArrowRight, ScanLine } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { BroadcastDialog } from '../../../../../components/broadcasts/BroadcastDialog';
import { useChange } from '../../../../../hooks/useChange';
import { useEventMoment } from '../../../../../hooks/useEventMoment';
import { TeamScanner } from '../../../../../components/scanner/LazyTeamScanner';
import { Button } from '../../../../../components/ui/button';
import { PageBand } from '../../../../../components/ui/page-band';
import { api } from '../../../../../lib/api/functions';
import { useMutation } from '../../../../../lib/api/react';
import type { Doc, EventOverview } from '../../../../../lib/api/types';
import { intakeStart } from '../../../../../lib/intakeTime';
import {
  type beforeSteps,
  helpersMissing,
  settleFigures,
  type FiguresPhase,
  type OrganizerStep,
} from '../../../../../lib/nextSteps';
import { formatDateTimeDE, formatPrice } from '../../../../../lib/utils';
import type { HelperPermission } from '../../../../../shared/constants';
import { sharedLocale } from '../../../../../i18n/format';
import { formatBerlinRange, formatBerlinTime } from '../../../../../shared/berlinTime';
import type { dueShift, VolunteerTask } from '../../../../../shared/volunteers';
import { sellerTimes } from '../../../../../shared/eventFeatures';

/** Where the rights of a shift are used; the first one that fits is the button */
const SHIFT_PAGES = [
  { of: 'sale', label: 'dashboard.next.sale', page: '/checkout' },
  { of: 'intake', label: 'dashboard.next.intake', page: '/intake' },
  { of: 'payout', label: 'dashboard.next.settle', page: '/settle' },
  { of: 'return', label: 'band.toReturnOpen', page: '/sellers?filter=return' },
] as const;

/**
 * What is due at the bazaar now, big, with the one button for it: by the step of the roadmap
 * before the start, the takings while it runs, the settlement after it. What keeps the bazaar
 * from the public (rejected, in review) comes before its steps.
 */
export function OverviewBand({
  event,
  now,
  phase,
  overview,
  first,
  step,
  resubmit,
  shift,
  canLead,
  can,
}: {
  event: Doc<'events'>;
  now: number;
  phase: FiguresPhase;
  overview: EventOverview;
  /** What comes before all steps */
  first?: ReturnType<typeof beforeSteps>;
  /** The step due now, of those the viewer may take */
  step: OrganizerStep | undefined;
  /** Hands a rejected bazaar in again, beside the way to its settings */
  resubmit?: React.ReactNode;
  /** The shift the viewer is on, or their next one */
  shift?: ReturnType<typeof dueShift>;
  canLead: boolean;
  can: (permission: HelperPermission) => boolean;
}) {
  const { t } = useTranslation('organizer');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const savePromo = useMutation(api.promos.savePromo);
  const { run, busy: saving } = useChange();
  /** Posters of their own or none at all: on to the next step; the page fills in its defaults */
  const skipPromo = () =>
    run(() => savePromo({ eventId: event._id, promo: {} }), t('band.promoteSkipped'));
  const moment = useEventMoment(event, now);
  const base = `/events/view/${event._id}`;
  const { items } = overview;
  const shifts = overview.missingHelpers.filter((one) => !one.supplies);

  const go = (label: string, to: string) => (
    <Button asChild size="lg">
      <Link to={to}>
        {label}
        <ArrowRight />
      </Link>
    </Button>
  );
  const scan = (variant: 'default' | 'band') => (
    <Button variant={variant} size="lg" onClick={() => setScannerOpen(true)}>
      <ScanLine /> {t('band.scan')}
    </Button>
  );
  const scans = can('intake') || can('sale') || can('return') || can('payout');

  /** What is done at the shift, by the rights that come with it */
  const shiftAction = (task: VolunteerTask) => {
    const right = SHIFT_PAGES.find(({ of }) => task.permissions.includes(of) && can(of));
    return right && go(t(right.label), base + right.page);
  };

  type Content = { title: string; text?: React.ReactNode; actions?: React.ReactNode };
  const content = (): Content => {
    if (first === 'rejected') {
      return {
        title: t('band.rejected'),
        text: event.rejectionReason ? (
          <span className="whitespace-pre-line">{event.rejectionReason}</span>
        ) : (
          t('band.rejectedText')
        ),
        actions: (
          <>
            {go(t('band.changeDetails'), `${base}/settings`)}
            {resubmit}
          </>
        ),
      };
    }
    if (first === 'pending') {
      return {
        title: t('band.pending'),
        text: t('band.pendingText'),
        actions: (
          <Button asChild variant="band" size="lg">
            <Link to={`${base}/promo`}>{t('band.prepare')}</Link>
          </Button>
        ),
      };
    }
    if (phase === 'sale') {
      const sold = t('band.soldItems', { count: overview.itemsSold });
      const known = overview.revenue !== undefined;
      return {
        title: known ? t('band.revenue', { amount: formatPrice(overview.revenue!) }) : sold,
        text: known ? `${sold}.` : undefined,
        actions: (
          <>
            {can('sale') && go(t('dashboard.next.sale'), `${base}/checkout`)}
            {scans && scan(can('sale') ? 'band' : 'default')}
          </>
        ),
      };
    }
    const { open, transfers, atTheTable, toReturn } = settleFigures(overview);
    switch (step) {
      case 'promote':
        return {
          title: t('band.promote'),
          text: t('band.promoteText'),
          actions: (
            <>
              {go(t('dashboard.next.promote'), `${base}/promo`)}
              <Button variant="band" size="lg" disabled={saving} onClick={() => void skipPromo()}>
                {t('band.promoteDone')}
              </Button>
            </>
          ),
        };
      case 'sellers':
        if (overview.applications > 0) {
          return {
            title: t('band.applications', { count: overview.applications }),
            text: t('band.applicationsText'),
            actions: go(t('band.applicationsOpen'), `${base}/applications`),
          };
        }
        return {
          title: t('band.sellers'),
          text: t('band.sellersText'),
          actions: go(t('dashboard.next.sellers'), `${base}/sellers`),
        };
      case 'helpers':
        return {
          title: t('band.helpers', { count: helpersMissing(shifts) }),
          text: `${shifts.map((one) => `${one.title}: ${one.missing}`).join(', ')}. ${t('band.helpersText')}`,
          actions: (
            <>
              <Button size="lg" onClick={() => setAskOpen(true)}>
                {t('band.askHelpers')}
              </Button>
              <Button asChild variant="band" size="lg">
                <Link to={`${base}/volunteers`}>{t('band.showPlan')}</Link>
              </Button>
            </>
          ),
        };
      case 'intake':
        return phase === 'prepare'
          ? {
              title: t(
                sellerTimes(event).dropoffStart ? 'band.intakeAhead' : 'band.intakeAheadOpen',
                {
                  time: formatDateTimeDE(intakeStart(event)),
                }
              ),
              text: t('dashboard.steps.intakeText', { count: items.total }),
              actions: go(t('dashboard.next.intake'), `${base}/intake`),
            }
          : {
              title:
                items.announced > 0
                  ? t('band.intakeMissing', { count: items.announced })
                  : t('band.intakeOpen'),
              text: t('band.intakeText', {
                count: items.available + items.sold,
                total: items.total,
              }),
              actions: (
                <>
                  {go(t('dashboard.next.intake'), `${base}/intake`)}
                  {scan('band')}
                </>
              ),
            };
      case 'sale':
        return {
          title: t('band.saleAhead'),
          text: t('band.saleAheadText', { time: formatDateTimeDE(event.startDate) }),
          actions: go(t('dashboard.next.sale'), `${base}/checkout`),
        };
      case 'settle':
        if (atTheTable === 0 && transfers > 0) {
          return {
            title: t('band.transfers', { count: transfers }),
            text: t('band.transfersText'),
            actions: go(t('settle.openTransfers'), `${base}/transfers`),
          };
        }
        return {
          title: t('band.settle', { count: atTheTable }),
          text: t('band.settleText'),
          actions: go(t('band.settleNext'), `${base}/settle`),
        };
      default:
        if (phase === 'wrapUp' && open === 0 && toReturn > 0 && can('return')) {
          return {
            title: t('band.toReturn', { count: toReturn }),
            text: t('band.toReturnText'),
            actions: go(t('band.toReturnOpen'), `${base}/sellers?filter=return`),
          };
        }
        // Nothing to do for this viewer
        return phase === 'wrapUp' && open === 0
          ? {
              title: t('band.done'),
              text: t('dashboard.next.allDone'),
              actions: canLead && go(t('dashboard.again.action'), `/events/new?from=${event._id}`),
            }
          : { title: event.title, text: canLead ? undefined : t('team.nothingNow') };
    }
  };
  /** Who helps reads first what is theirs to do, as long as nothing else is due now */
  const ownContent = (): Content => {
    const regular = content();
    if (!shift || first === 'rejected' || first === 'pending') return regular;
    const { task, running } = shift;
    if (running) {
      const action = shiftAction(task);
      return {
        title: t('band.shiftNow', { task: task.title, time: formatBerlinTime(task.ends) }),
        text: [t('band.shiftNowText'), task.instructions].filter(Boolean).join(' '),
        actions: action ? (
          <>
            {action}
            {scan('band')}
          </>
        ) : (
          regular.actions
        ),
      };
    }
    if (step && phase !== 'prepare' && phase !== 'sale') return regular;
    return {
      title: t('band.shiftNext', { task: task.title }),
      text: [`${formatBerlinRange(task.starts, task.ends, sharedLocale())}.`, task.instructions]
        .filter(Boolean)
        .join(' '),
      actions: regular.actions,
    };
  };
  const { title, text, actions } = ownContent();

  return (
    <>
      <PageBand
        data-testid="overview-band"
        eyebrow={title === event.title ? moment : `${moment} · ${event.title}`}
        title={title}
        text={text}
        actions={actions}
      />
      <TeamScanner eventId={event._id} open={scannerOpen} onOpenChange={setScannerOpen} />
      {canLead && (
        <BroadcastDialog
          eventId={event._id}
          open={askOpen}
          onOpenChange={setAskOpen}
          initialSubject={t('band.askSubject')}
          initialBody={t('band.askBody', {
            event: event.title,
            shifts: shifts.map((one) => `- ${one.title}`).join('\n'),
          })}
        />
      )}
    </>
  );
}
