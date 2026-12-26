import type { ReactNode } from 'react';
import { ArrowRight, ChevronRight, CircleCheck, CircleDot, Lock } from 'lucide-react';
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
import { InfoTip } from '../../ui/info-tip';
import { FeeGroupBadge } from '../FeeGroupBadge';
import { SettlementBadge } from '../SettlementBadge';
import { SettlementSums } from '../SettlementSums';
import { DetailRow, DetailSection } from './DetailSection';
import { promisedBy, type ItemCounts, type SellerStep } from './sellerSteps';

/**
 * The blocks of the seller details (#432), each for itself: another one is added by a line in
 * SellerDetailsSheet. They only show; everything is done on the page they link to, with its
 * own checks.
 */

const linkClass = 'text-sm font-medium text-primary hover:underline';

export type OpenShift = { id: string; title: string };

/** What the viewer still has to do for the seller, each with the way there */
export function StepsSection({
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
  paths: { items: string; settlement: string; plan: string };
}) {
  const { t } = useTranslation('organizer');
  // What the viewer may not do is no step for them: a row that leads nowhere (#481)
  const own = steps.filter((step) => can(step.needs));
  const rows: { key: string; text: string; to: string }[] = [
    ...own.map((step) => ({
      key: step.kind,
      text: t(`sellerDetails.step.${step.kind}`, {
        count: step.count,
        amount: step.amount === undefined ? undefined : formatPrice(step.amount),
        group: vendor.feeGroup?.label,
      }),
      to: ['payOut', 'collect', 'settle'].includes(step.kind) ? paths.settlement : paths.items,
    })),
    ...shifts.map((shift) => ({
      key: shift.id,
      text: t('sellerDetails.step.release', { task: shift.title }),
      to: paths.plan,
    })),
  ];
  return (
    <DetailSection title={t('sellerDetails.steps')}>
      {rows.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CircleCheck aria-hidden className="size-4 shrink-0 text-success-soft-foreground" />
          {t(steps.length > 0 ? 'team.noStepsForYou' : 'sellerDetails.noSteps')}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {rows.map((row) => (
            <li key={row.key}>
              <StepRow to={row.to}>{row.text}</StepRow>
            </li>
          ))}
        </ul>
      )}
    </DetailSection>
  );
}

function StepRow({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <CircleDot aria-hidden className="size-4 shrink-0 text-warning-soft-foreground" />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}

/** How many items there are, the way they stand on the items page */
export function ItemsSection({ items, path }: { items: ItemCounts; path: string }) {
  const { t } = useTranslation('organizer');
  const figures = [
    [t('sellerDetails.registered'), items.registered],
    [t('sellerDetails.accepted'), items.accepted],
    [t('sellerDetails.sold'), items.sold],
    [t('sellerDetails.toReturn'), items.toReturn],
  ] as const;
  const also = [
    items.returned > 0 && t('sellerDetails.alsoReturned', { count: items.returned }),
    items.toDonate > 0 && t('sellerDetails.alsoToDonate', { count: items.toDonate }),
    items.donated > 0 && t('sellerDetails.alsoDonated', { count: items.donated }),
    items.rejected > 0 && t('sellerDetails.alsoRejected', { count: items.rejected }),
  ].filter(Boolean);
  return (
    <DetailSection
      title={
        <>
          <Link to={path} className="inline-flex items-center gap-1 text-primary hover:underline">
            {t('sellerDetails.items')}
            <ArrowRight aria-hidden className="size-3.5" />
          </Link>
          <InfoTip>{t('sellerDetails.itemsInfo')}</InfoTip>
        </>
      }
    >
      <dl className="grid grid-cols-4 gap-2">
        {figures.map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col-reverse justify-end gap-0.5">
            <dt className="text-xs leading-tight text-muted-foreground [overflow-wrap:anywhere]">
              {label}
            </dt>
            <dd className="font-display text-xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {also.length > 0 && <p className="text-xs text-muted-foreground">{also.join(' · ')}</p>}
    </DetailSection>
  );
}

/** What the seller is at the bazaar and which fees count for them */
export function ParticipationSection({
  vendor,
  isOwner,
}: {
  vendor: VendorWithCalculations;
  isOwner: boolean;
}) {
  const { t } = useTranslation('organizer');
  const onlyHelps = helpsOnly(vendor);
  const status = vendor.excluded
    ? 'statusExcluded'
    : vendor.managedByEventId
      ? 'statusWalkIn'
      : 'statusSeller';
  return (
    <DetailSection title={t('sellerDetails.participation')}>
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

/** The settlement as it is on its own page, with the same numbers */
export function SettlementSection({
  vendor,
  soldCount,
  path,
  children,
}: {
  vendor: VendorWithCalculations;
  soldCount: number;
  /** How the seller gets the money */
  children?: ReactNode;
  /** Missing when the viewer may not settle */
  path?: string;
}) {
  const { t } = useTranslation('organizer');
  const nothing = vendor.settlement === 'nothingHandedIn' && !vendor.hasMoney;
  return (
    <DetailSection
      title={t('sellerDetails.settlement')}
      action={!nothing && <SettlementBadge vendor={vendor} />}
    >
      {vendor.amountsHidden ? (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t('sellerDetails.amountsHidden')}
        </p>
      ) : nothing ? (
        <p className="text-sm text-muted-foreground">{t('sellerDetails.nothingHandedIn')}</p>
      ) : (
        <SettlementSums vendor={vendor} soldCount={soldCount} />
      )}
      {children}
      {path && !nothing && (
        <Link to={path} className={linkClass}>
          {t('sellerDetails.openSettlement')}
        </Link>
      )}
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
}: {
  vendor: VendorWithCalculations;
  plan: VolunteerPlan;
  vendors: VendorWithCalculations[];
  ownerId: string;
  path: string;
}) {
  const { t } = useTranslation('organizer');
  const locale = sharedLocale();
  const promised = promisedBy(plan, vendor._id);
  return (
    <DetailSection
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
              {entry.confirmed ? (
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
