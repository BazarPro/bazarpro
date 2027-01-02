import {
  CalendarClock,
  CloudUpload,
  HandHeart,
  HandHelping,
  History,
  Inbox,
  Landmark,
  PackageOpen,
  Printer,
  ShoppingBag,
  TriangleAlert,
  UserCheck,
  UserPen,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LinkList, LinkRow } from '../../../../../components/ui/link-list';
import { spotsLeft } from '../../../../../components/participation/registrationText';
import { api } from '../../../../../lib/api/functions';
import { useOptionalQuery } from '../../../../../lib/api/react';
import type { Doc, EventOverview } from '../../../../../lib/api/types';
import { settleFigures, type FiguresPhase, type OrganizerStep } from '../../../../../lib/nextSteps';
import { pendingChangesPath } from '../../../../../lib/pendingChanges';
import { formatDateTimeDE } from '../../../../../lib/utils';
import { formatBerlinTime } from '../../../../../shared/berlinTime';
import type { HelperPermission } from '../../../../../shared/constants';
import { resolveEventFeatures } from '../../../../../shared/eventFeatures';
import { useProvisional } from './useProvisional';

/** A change of shifts is news this long before */
const SHIFT_SOON_MS = 60 * 60 * 1000;

type Task = {
  id: string;
  icon: LucideIcon;
  title: string;
  text?: string;
  to: string;
  tone?: 'alert';
};

/**
 * What waits for the viewer besides the one thing in the band: each row says what it is and
 * leads to where it is done. Urgent ones first.
 */
export function OverviewTasks({
  event,
  now,
  phase,
  overview,
  step,
  leftBehind,
  canLead,
  can,
}: {
  event: Doc<'events'>;
  now: number;
  phase: FiguresPhase;
  overview: EventOverview;
  step: OrganizerStep | undefined;
  /** Steps before the current one that are still open: easy to forget */
  leftBehind: { id: string; icon: LucideIcon; title: string; text?: string; to: string }[];
  canLead: boolean;
  can: (permission: HelperPermission) => boolean;
}) {
  const { t } = useTranslation('organizer');
  const eventId = event._id;
  const base = `/events/view/${eventId}`;
  const over = phase === 'wrapUp';
  const provisional = useProvisional(eventId, overview.openConflicts, api.insights.getOverview);
  const lead = canLead ? { eventId } : 'skip';
  const applications = useOptionalQuery(api.eventApplications.list, over ? 'skip' : lead);
  const regulars = useOptionalQuery(api.invitationLists.get, over ? 'skip' : lead);
  const plan = useOptionalQuery(
    api.volunteers.plan,
    canLead && phase === 'sale' ? { eventId, roster: false } : 'skip'
  );
  const reservations = useOptionalQuery(
    api.reservations.listForTeam,
    phase === 'sale' && can('sale') && resolveEventFeatures(event).reservations
      ? { eventId }
      : 'skip'
  );

  const open = applications?.filter((one) => one.status === 'open').length ?? 0;
  const waitingList = applications?.filter((one) => one.status === 'waiting').length ?? 0;
  const places = spotsLeft(event) ?? 0;
  const unplanned =
    regulars?.entries.filter((one) => one.status === 'waiting' && one.sendAt === undefined)
      .length ?? 0;
  const toPack =
    reservations?.reservations.filter((one) => !one.packedAt && !one.closedAt).length ?? 0;
  const nextShift = plan?.tasks.find(
    (task) => !task.supplies && task.starts > now && task.starts - now <= SHIFT_SOON_MS
  );
  const { items } = overview;
  const settle = settleFigures(overview);
  const { toReturn } = settle;
  // What the band says already is not repeated below it
  const inBand = {
    applications: step === 'sellers' && overview.applications > 0,
    transfer: step === 'settle' && settle.atTheTable === 0,
    return: !step && settle.open === 0 && can('return'),
  };
  const missing = overview.missingHelpers;

  const tasks: (Task | false)[] = [
    provisional.reasons.length > 0 &&
      (phase === 'sale' || over) && {
        id: 'provisional',
        icon: provisional.waiting > 0 ? CloudUpload : TriangleAlert,
        tone: 'alert',
        title: t('cashiers.provisionalTitle'),
        text: provisional.reasons.join(' '),
        to: provisional.waiting > 0 ? pendingChangesPath(eventId) : `${base}/cash`,
      },
    open > 0 &&
      !inBand.applications && {
        id: 'applications',
        icon: Inbox,
        title: t('waiting.applications', { count: open }),
        text: t('waiting.applicationsText'),
        to: `${base}/applications`,
      },
    open === 0 &&
      waitingList > 0 &&
      places > 0 && {
        id: 'applications',
        icon: Inbox,
        title: t('waiting.placesFree', { count: places }),
        text: t('waiting.waitingList', { count: waitingList }),
        to: `${base}/applications`,
      },
    unplanned > 0 && {
      id: 'regulars',
      icon: History,
      title: t('regulars.title'),
      text: t('regulars.bar.waiting', { count: unplanned }),
      to: `${base}/regulars`,
    },
    canLead &&
      !!regulars &&
      regulars.entries.length === 0 &&
      event.startDate > now &&
      overview.sellers === 0 && {
        id: 'regulars',
        icon: History,
        title: t('regulars.bar.offer'),
        text: t('regulars.bar.offerText'),
        to: `${base}/regulars`,
      },
    nextShift !== undefined && {
      id: 'shift',
      icon: CalendarClock,
      title: t('waiting.shift', {
        shift: nextShift.title,
        time: formatBerlinTime(nextShift.starts),
      }),
      text: t('waiting.shiftText', { taken: nextShift.taken, total: nextShift.capacity }),
      to: `${base}/volunteers`,
    },
    toPack > 0 && {
      id: 'reservations',
      icon: ShoppingBag,
      title: t('waiting.reservations', { count: toPack }),
      text: t('waiting.reservationsText', {
        time: formatDateTimeDE(reservations!.pickupUntil),
      }),
      to: `${base}/reservations`,
    },
    canLead &&
      (phase === 'prepare' || phase === 'intake') &&
      overview.sellersWithoutItems > 0 && {
        id: 'withoutItems',
        icon: UserPen,
        title: t('waiting.withoutItems', { count: overview.sellersWithoutItems }),
        text: t('waiting.withoutItemsText'),
        to: `${base}/sellers?filter=withoutItems`,
      },
    (canLead || can('intake')) &&
      !over &&
      (overview.labelsToPrint ?? 0) > 0 && {
        id: 'labels',
        icon: Printer,
        title: t('waiting.labels', { count: overview.labelsToPrint }),
        text: t('waiting.labelsText'),
        to: `${base}/sellers?filter=withoutPrinter`,
      },
    canLead &&
      overview.helpersToConfirm > 0 && {
        id: 'confirm',
        icon: HandHeart,
        title: t('waiting.confirm', { count: overview.helpersToConfirm }),
        text: t('waiting.confirmText'),
        to: `${base}/volunteers?filter=confirm`,
      },
    canLead &&
      step !== 'helpers' &&
      missing.length > 0 && {
        id: 'helpers',
        icon: HandHeart,
        title: t('waiting.helpers', {
          count: missing.reduce((sum, one) => sum + one.missing, 0),
        }),
        text: missing.map((one) => `${one.title}: ${one.missing}`).join(', '),
        to: `${base}/volunteers?filter=open`,
      },
    canLead &&
      overview.helpersToCheck > 0 && {
        id: 'attended',
        icon: UserCheck,
        title: t('waiting.attended', { count: overview.helpersToCheck }),
        text: t('waiting.attendedText'),
        to: `${base}/volunteers?filter=confirm`,
      },
    over &&
      toReturn > 0 &&
      !inBand.return && {
        id: 'return',
        icon: HandHelping,
        title: t('waiting.toReturn', { count: toReturn }),
        text: items.released > 0 ? t('overview.toDonate', { count: items.released }) : undefined,
        to: `${base}/sellers?filter=return`,
      },
    over &&
      settle.transfers > 0 &&
      !inBand.transfer && {
        id: 'transfer',
        icon: Landmark,
        title: t('waiting.transfer', { count: overview.toTransfer }),
        text: t('waiting.transferText'),
        to: `${base}/${can('payout') ? 'transfers' : 'sellers?filter=transfer'}`,
      },
    ...leftBehind.map((one): Task => ({ ...one, icon: one.icon ?? PackageOpen })),
  ];
  const shown = tasks.filter((task) => task !== false);
  // "Nothing to do" below a band that names something to do would only confuse
  if (shown.length === 0) return null;

  return (
    <section aria-labelledby="overview-tasks" data-testid="overview-tasks">
      <h2 id="overview-tasks" className="mb-2 text-xl font-extrabold">
        {t(phase === 'sale' ? 'waiting.now' : 'waiting.title')}
      </h2>
      <LinkList>
        {shown.map(({ id, ...task }) => (
          <LinkRow key={id} data-testid={`task-${id}`} {...task} />
        ))}
      </LinkList>
    </section>
  );
}
