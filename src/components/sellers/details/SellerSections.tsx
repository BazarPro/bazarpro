import { ChevronRight, CircleCheck, CircleDot, Landmark } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { sharedLocale } from '../../../i18n/format';
import type { VendorWithCalculations } from '../../../lib/api/types';
import { formatPrice } from '../../../lib/utils';
import { formatBerlinDate } from '../../../shared/berlinTime';
import type { HelperPermission } from '../../../shared/constants';
import { taskTime, type VolunteerPlan } from '../../../shared/volunteers';
import { HelperRoles } from '../../helpers/HelperRoles';
import { helpsOnly, needsRelease } from '../../helpers/volunteerNames';
import { Badge } from '../../ui/badge';
import { FeeGroupBadge } from '../FeeGroupBadge';
import { DetailRow, DetailSection } from './DetailSection';
import { promisedBy, type SellerStep } from './sellerSteps';

/** The blocks of a seller's page (#432) besides handing in and settling, each for itself */

const linkClass = 'text-sm font-medium text-primary hover:underline';

export type OpenShift = { id: string; title: string };

/** What the viewer still has to do for the seller, each with the way there */
export function SellerSteps({
  steps,
  shifts,
  vendor,
  can,
  paths,
}: {
  steps: SellerStep[];
  /** Shifts whose rights the organizer has not released */
  shifts: OpenShift[];
  vendor: VendorWithCalculations;
  can: (permission: HelperPermission) => boolean;
  paths: { intake: string; settlement: string; plan: string };
}) {
  const { t } = useTranslation('organizer');
  // What the viewer may not do is no step for them: a row that leads nowhere (#481)
  const own = steps.filter((step) => can(step.needs));
  const settles = can('payout');
  const rows = [
    ...own.map((step) => ({
      key: step.kind as string,
      text: t(`sellerDetails.step.${step.kind}`, {
        count: step.count,
        amount: step.amount === undefined ? undefined : formatPrice(step.amount),
        group: vendor.feeGroup?.label,
      }),
      // Who settles gives the items back there; the others only have the items
      to:
        settles && (step.needs === 'payout' || step.kind === 'return')
          ? paths.settlement
          : paths.intake,
      // Nothing to do at the table: the bank has it
      waits: step.kind === 'onTheWay' || step.kind === 'transfer',
    })),
    ...shifts.map((shift) => ({
      key: shift.id,
      text: t('sellerDetails.step.release', { task: shift.title }),
      to: paths.plan,
      waits: false,
    })),
  ];
  if (rows.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <CircleCheck aria-hidden className="size-4 shrink-0 text-success-soft-foreground" />
        {t(steps.length > 0 ? 'team.noStepsForYou' : 'sellerDetails.noSteps')}
      </p>
    );
  }
  return (
    <ul aria-label={t('sellerDetails.steps')} className="flex flex-wrap gap-2">
      {rows.map((row) => (
        <li key={row.key} className="max-sm:w-full">
          <Link
            to={row.to}
            className="flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-medium shadow-xs outline-none hover:border-primary/50 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
          >
            {row.waits ? (
              <Landmark aria-hidden className="size-4 shrink-0 text-primary" />
            ) : (
              <CircleDot aria-hidden className="size-4 shrink-0 text-warning-soft-foreground" />
            )}
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{row.text}</span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** What the seller is at the bazaar and which fees count for them */
export function ParticipationSection({
  vendor,
  isOwner,
  className,
}: {
  vendor: VendorWithCalculations;
  isOwner: boolean;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const onlyHelps = helpsOnly(vendor);
  const status = vendor.excluded
    ? 'statusExcluded'
    : vendor.managedByEventId
      ? 'statusWalkIn'
      : 'statusSeller';
  return (
    <DetailSection className={className} title={t('sellerDetails.participation')}>
      <dl className="space-y-2">
        <DetailRow label={t('sellerDetails.status')}>
          {isOwner
            ? t('sellers.owner')
            : onlyHelps
              ? t('team.helpsOnly')
              : t(`sellerDetails.${status}`)}
        </DetailRow>
        {!onlyHelps && (
          <DetailRow label={t('sellerDetails.feeGroup')}>
            <span className="flex flex-wrap items-center justify-end gap-1.5">
              {vendor.feeGroup ? (
                <FeeGroupBadge group={vendor.feeGroup} />
              ) : (
                `${t('sellerFeeGroup.none')} ·`
              )}
              <span className="tabular-nums">
                {t('sellerDetails.percent', { percent: vendor.commissionPercent })}
              </span>
            </span>
          </DetailRow>
        )}
        {vendor.isHelper && !isOwner && (
          <DetailRow label={t('sellerDetails.rights')}>
            <HelperRoles vendor={vendor} />
          </DetailRow>
        )}
      </dl>
    </DetailSection>
  );
}

/** The shifts and supply lists the seller promised in the volunteer plan */
export function HelpSection({
  vendor,
  plan,
  vendors,
  ownerId,
  path,
  className,
}: {
  vendor: VendorWithCalculations;
  plan: VolunteerPlan;
  vendors: VendorWithCalculations[];
  ownerId: string;
  path: string;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const locale = sharedLocale();
  const promised = promisedBy(plan, vendor._id);
  return (
    <DetailSection
      className={className}
      title={t('sellerDetails.help')}
      action={
        <Link to={path} className={linkClass}>
          {t('sellerDetails.openPlan')}
        </Link>
      }
    >
      {promised.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('sellerDetails.noHelp')}</p>
      ) : (
        <ul className="space-y-3">
          {promised.map(({ entry, task }) => (
            <li key={entry.id} className="flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                <div className="font-medium [overflow-wrap:anywhere]">
                  {task.title}
                  {entry.variant && ` · ${entry.variant}`}
                </div>
                <div className="text-xs text-muted-foreground">
                  {task.supplies && `${t('sellerDetails.supplies')} · `}
                  {formatBerlinDate(task.starts, locale)}, {taskTime(task, locale)}
                </div>
              </div>
              {entry.attended ? (
                <Badge variant="success">{t('sellerDetails.attended')}</Badge>
              ) : entry.confirmed ? (
                <Badge variant="success">{t('sellerDetails.confirmed')}</Badge>
              ) : needsRelease(entry, task, vendors, ownerId) ? (
                <Badge variant="warning">{t('sellerDetails.toRelease')}</Badge>
              ) : (
                <Badge variant="secondary">{t('sellerDetails.signed')}</Badge>
              )}
            </li>
          ))}
        </ul>
      )}
    </DetailSection>
  );
}
