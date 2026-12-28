import { ArrowRight, ScanLine } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { BroadcastDialog } from '../../../../../components/broadcasts/BroadcastDialog';
import { useEventMoment } from '../../../../../hooks/useEventMoment';
import { TeamScanner } from '../../../../../components/scanner/LazyTeamScanner';
import { Button } from '../../../../../components/ui/button';
import { PageBand } from '../../../../../components/ui/page-band';
import type { Doc, EventOverview } from '../../../../../lib/api/types';
import { intakeStart } from '../../../../../lib/intakeTime';
import {
  helpersMissing,
  type FiguresPhase,
  type OrganizerStep,
} from '../../../../../lib/nextSteps';
import { formatDateTimeDE, formatPrice } from '../../../../../lib/utils';
import type { HelperPermission } from '../../../../../shared/constants';
import { sellerTimes } from '../../../../../shared/eventFeatures';

/**
 * What is due at the bazaar now, big, with the one button for it: by the step of the roadmap
 * before the start, the takings while it runs, the settlement after it.
 */
export function OverviewBand({
  event,
  now,
  phase,
  overview,
  step,
  canLead,
  can,
}: {
  event: Doc<'events'>;
  now: number;
  phase: FiguresPhase;
  overview: EventOverview;
  /** The step due now, of those the viewer may take */
  step: OrganizerStep | undefined;
  canLead: boolean;
  can: (permission: HelperPermission) => boolean;
}) {
  const { t } = useTranslation('organizer');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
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

  const content = (): { title: string; text?: string; actions?: React.ReactNode } => {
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
    const open = overview.toSettle - overview.settled;
    switch (step) {
      case 'promote':
        return {
          title: t('band.promote'),
          text: t('band.promoteText'),
          actions: go(t('dashboard.next.promote'), `${base}/promo`),
        };
      case 'sellers':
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
        return {
          title: t('band.settle', { count: open }),
          text: t('band.settleText'),
          actions: go(t('band.settleNext'), `${base}/settle`),
        };
      default:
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
  const { title, text, actions } = content();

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
