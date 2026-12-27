import {
  Banknote,
  HandHeart,
  HandHelping,
  Package,
  PackageCheck,
  PackageOpen,
  ShoppingBag,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '../../../../../components/ui/button';
import { Notice } from '../../../../../components/ui/notice';
import { StatStrip, type StatItem } from '../../../../../components/ui/stat-tile';
import { dateLocale } from '../../../../../i18n/format';
import { api } from '../../../../../lib/api/functions';
import type { EventOverview, Id } from '../../../../../lib/api/types';
import type { FiguresPhase } from '../../../../../lib/nextSteps';
import { pendingChangesPath } from '../../../../../lib/pendingChanges';
import { formatPrice } from '../../../../../lib/utils';
import type { HelperPermission } from '../../../../../shared/constants';
import { useProvisional } from './useProvisional';

type Out = 'rejected' | 'returned' | 'donated';

/**
 * The figures that matter now (#431): who and what comes, what is still to be handed in,
 * what is sold, what is left to return and settle. Each opens the list it counts.
 */
export function OverviewFigures({
  eventId,
  phase,
  overview,
  helpers,
  can,
}: {
  eventId: Id<'events'>;
  phase: FiguresPhase;
  overview: EventOverview;
  /** Places of the volunteer plan; `total` 0 without one or without the right to it */
  helpers: { taken: number; free: number; total: number };
  can: (permission: HelperPermission) => boolean;
}) {
  const { t } = useTranslation('organizer');
  const provisional = useProvisional(eventId, overview.openConflicts, api.insights.getOverview);
  const base = `/events/view/${eventId}`;
  const { items } = overview;
  const count = (value: number) => value.toLocaleString(dateLocale());
  // The total has them, too: said so, or it does not add up with the other two (#495)
  const { returned, donated } = items;
  const rejected =
    items.total - items.announced - items.available - items.sold - returned - donated;
  const outOfSale = (Object.entries({ rejected, returned, donated }) as [Out, number][])
    .filter(([, number]) => number > 0)
    .map(([state, number]) => t(`overview.${state}`, { count: number }))
    .join(', ');
  const revenue: StatItem[] =
    overview.revenue === undefined
      ? []
      : [
          {
            icon: Banknote,
            label: t('overview.revenue'),
            value: `${formatPrice(overview.revenue)} €`,
            to: `${base}/cash`,
          },
        ];

  const toTransfer = overview.toTransfer ?? 0;
  const atTheTable = overview.toSettle - overview.settled - toTransfer;
  const figures: Record<FiguresPhase, () => StatItem[]> = {
    prepare: () => [
      overview.places === undefined
        ? {
            icon: Users,
            label: t('overview.sellers'),
            value: count(overview.sellers),
            to: `${base}/sellers`,
          }
        : {
            icon: Users,
            label: t('overview.places'),
            value: `${count(overview.placesTaken ?? 0)} / ${count(overview.places)}`,
            to: `${base}/sellers`,
          },
      {
        icon: Package,
        label: t('overview.items'),
        value: count(items.total),
        to: `${base}/products`,
      },
      ...(helpers.total > 0
        ? [
            {
              icon: HandHeart,
              label: t('overview.helpers'),
              value: count(helpers.free),
              urgent: helpers.free > 0,
              to: `${base}/volunteers`,
            },
          ]
        : []),
    ],
    intake: () => [
      {
        icon: PackageCheck,
        label: t('overview.accepted'),
        value: count(items.available),
        to: `${base}/products?tab=available`,
      },
      {
        icon: PackageOpen,
        label: t('overview.waiting'),
        value: count(items.announced),
        urgent: items.announced > 0,
        to: `${base}/products?tab=announced`,
      },
      {
        icon: Package,
        label: t('overview.registered'),
        value: count(items.total),
        hint: outOfSale.length > 0 ? t('overview.including', { parts: outOfSale }) : undefined,
        to: `${base}/products`,
      },
    ],
    sale: () => [
      ...revenue,
      {
        icon: ShoppingCart,
        label: t('overview.purchases'),
        value: count(overview.purchases),
        hint:
          overview.unassignedItems > 0
            ? t('overview.unassigned', { count: overview.unassignedItems })
            : undefined,
        // The list of purchases needs one of these rights
        to: can('sale') || can('cashSummary') ? `${base}/receipts` : `${base}/products?tab=sold`,
      },
      {
        icon: ShoppingBag,
        label: t('overview.sold'),
        value: count(overview.itemsSold),
        to: `${base}/products?tab=sold`,
      },
    ],
    wrapUp: () => [
      {
        icon: HandHelping,
        label: t('overview.toReturn'),
        value: count(items.available - items.released),
        hint: items.released > 0 ? t('overview.toDonate', { count: items.released }) : undefined,
        urgent: items.available > 0,
        to: `${base}/sellers?filter=return`,
      },
      {
        icon: Users,
        label: t('overview.toSettle'),
        // Those at the table; transfers wait for the bank
        value: count(atTheTable),
        hint: toTransfer > 0 ? t('overview.toTransfer', { count: toTransfer }) : undefined,
        urgent: atTheTable > 0,
        to: `${base}/sellers?filter=${atTheTable === 0 && toTransfer > 0 ? 'transfer' : 'payout'}`,
      },
      ...revenue,
    ],
  };
  const aboutSales = phase === 'sale' || phase === 'wrapUp';

  return (
    <section
      aria-label={t('overview.figures')}
      data-testid="overview-figures"
      className="space-y-3"
    >
      <StatStrip items={figures[phase]()} />
      {aboutSales && provisional.reasons.length > 0 && (
        <Notice
          variant="warning"
          title={t('cashiers.provisionalTitle')}
          action={
            (provisional.waiting > 0 || overview.openConflicts > 0) && (
              <Button asChild size="sm" variant="outline">
                <Link to={provisional.waiting > 0 ? pendingChangesPath(eventId) : `${base}/cash`}>
                  {t('cashiers.show')}
                </Link>
              </Button>
            )
          }
        >
          {provisional.reasons.join(' ')}
        </Notice>
      )}
    </section>
  );
}
