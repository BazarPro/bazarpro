import { useTranslation } from 'react-i18next';
import { InfoTip } from '../../../components/ui/info-tip';
import { api } from '../../../lib/api/functions';
import { useOptionalQuery, useQuery } from '../../../lib/api/react';
import type { Doc } from '../../../lib/api/types';
import { highestPayout } from '../../../lib/highestPayout';
import { formatDateDE, formatPrice } from '../../../lib/utils';
import { eventFees, groupFees } from '../../../shared/feeGroups';

/** Before the bazaar starts: what the seller gets when all of their items are sold */
export function UpcomingPayout({ event }: { event: Doc<'events'> }) {
  const { t } = useTranslation('sales');
  const products = useQuery(api.products.getMyProducts);
  const groups = event.features?.feeGroups ?? [];
  const mine = useOptionalQuery(
    api.feeGroups.getMyFeeGroup,
    groups.length > 0 ? { eventId: event._id } : 'skip'
  );
  // Wrong for a moment would be worse than a moment later
  if (!products || (groups.length > 0 && mine === undefined)) return null;
  const prices = products
    .filter(
      (item) =>
        !item.sold &&
        !item.donated &&
        item.eventIds?.includes(event._id) &&
        item.eventStatus !== 'rejected'
    )
    .map((item) => item.price);
  const group = groups.find((one) => one.id === mine?.applied);
  const { revenue, fees, payout } = highestPayout(
    prices,
    group ? groupFees(event, group) : eventFees(event)
  );
  if (payout <= 0) return null;
  return (
    <section
      data-testid="upcoming-payout"
      className="rounded-2xl bg-secondary/60 p-5 dark:bg-card sm:p-6"
    >
      <p className="text-sm text-muted-foreground">
        {event.title} · {formatDateDE(event.startDate)}
      </p>
      <h2 className="mt-1 text-2xl font-extrabold tabular-nums">
        {t('mySales.upTo', { amount: formatPrice(payout) })}
      </h2>
      <p className="mt-1 flex items-center gap-1 text-sm">
        {t('mySales.upToText', { count: prices.length })}
        <InfoTip>
          {t(fees > 0 ? 'mySales.upToInfo' : 'mySales.upToInfoFree', {
            revenue: formatPrice(revenue),
            fees: formatPrice(fees),
            payout: formatPrice(payout),
          })}
        </InfoTip>
      </p>
    </section>
  );
}
