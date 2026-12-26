import { ChevronRight, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../components/ui/card';
import { InfoTip } from '../../../../../components/ui/info-tip';
import { Skeleton } from '../../../../../components/ui/skeleton';
import { api } from '../../../../../lib/api/functions';
import { useQuery } from '../../../../../lib/api/react';
import type { CashierTakings, Id } from '../../../../../lib/api/types';
import { formatPrice } from '../../../../../lib/utils';
import { ProvisionalBadge } from './ProvisionalBadge';
import { formatMoment, useProvisional } from './useProvisional';

/** What each person at the cash desks took and when their last booking arrived (#441). */
export function CashiersCard({ eventId }: { eventId: Id<'events'> }) {
  const { t } = useTranslation('organizer');
  const takings = useQuery(api.insights.getCashiers, { eventId });
  const { reasons } = useProvisional(
    eventId,
    takings?.openConflicts ?? 0,
    api.insights.getCashiers
  );
  const empty = takings && takings.cashiers.length === 0 && !takings.unassigned;
  const byCard = !!takings && takings.totalCard > 0.005;

  const amounts = ({ cash, card }: { cash: number; card: number }, total = false) => (
    <span className="shrink-0 text-right tabular-nums">
      <span className="block whitespace-nowrap font-semibold">{formatPrice(cash + card)} €</span>
      {/* Without card payments everything is cash: said once, in the total */}
      {(byCard || total) && (
        <span className="block text-xs font-normal text-muted-foreground">
          <span className="whitespace-nowrap">
            {t('cashiers.cash', { amount: formatPrice(cash) })}
          </span>
          {byCard && (
            <>
              <span className="max-sm:hidden"> · </span>
              <span className="whitespace-nowrap max-sm:block">
                {t('cashiers.card', { amount: formatPrice(card) })}
              </span>
            </>
          )}
        </span>
      )}
    </span>
  );

  const row = (cashier: CashierTakings) => {
    const unknown = cashier.userId === undefined;
    const counts = [
      (cashier.purchases > 0 || !cashier.unassignedItems) &&
        t('cashiers.purchases', { count: cashier.purchases }),
      cashier.unassignedItems > 0 && t('cashiers.items', { count: cashier.unassignedItems }),
    ].filter(Boolean);
    return (
      <li key={cashier.userId ?? 'unassigned'}>
        <Link
          to={`/events/view/${eventId}/receipts?${unknown ? 'unassigned=1' : `cashier=${cashier.userId}`}`}
          className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-3 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-medium wrap-anywhere">
              {unknown
                ? t('cashiers.unassigned')
                : cashier.name || t(cashier.deleted ? 'cashiers.deleted' : 'cashiers.unnamed')}
            </span>
            <span className="block text-sm text-muted-foreground">
              {counts.join(' · ')}
              {cashier.lastBookingAt !== undefined && (
                <>
                  <span className="max-sm:hidden"> · </span>
                  <span className="max-sm:block">
                    {t('cashiers.last', { time: formatMoment(cashier.lastBookingAt) })}
                  </span>
                </>
              )}
            </span>
          </span>
          {amounts(cashier)}
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </Link>
      </li>
    );
  };

  return (
    <Card data-testid="cashiers">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
          <UserRound className="h-5 w-5 text-muted-foreground" aria-hidden />
          {t('cashiers.title')}
          <InfoTip>
            {t('cashiers.info')} {t('cash.allDesksOnline')}
            {takings?.unassigned && ` ${t('cashiers.unassignedInfo')}`}
          </InfoTip>
          <ProvisionalBadge reasons={reasons} />
        </CardTitle>
      </CardHeader>
      <CardContent>
        {!takings ? (
          <Skeleton className="h-24 w-full" />
        ) : empty ? (
          <p className="text-sm text-muted-foreground">{t('cashiers.none')}</p>
        ) : (
          <>
            <ul className="-mt-3 divide-y">
              {takings.cashiers.map(row)}
              {takings.unassigned && row(takings.unassigned)}
            </ul>
            <div className="flex items-center gap-3 border-t-2 pt-3 font-semibold">
              <span className="flex-1">{t('cashiers.total')}</span>
              {amounts({ cash: takings.totalCash, card: takings.totalCard }, true)}
              <span className="size-4 shrink-0" aria-hidden />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
