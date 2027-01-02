import i18n from '../i18n';
import type { api } from './api/functions';
import type { FunctionReturnType } from './api/types';
import { formatPrice } from './utils';

type SalesGroup = FunctionReturnType<typeof api.purchases.getMySales>[number];

/** What a seller has sold at one bazaar: how many items, and what is theirs after all fees */
export interface SoldSoFar {
  sold: number;
  revenue: number;
  /** Below zero: fees still to pay */
  payout: number;
  paid: boolean;
}

export function soldSoFar(
  sales: readonly SalesGroup[] | undefined,
  eventId: string
): SoldSoFar | undefined {
  if (!sales) return undefined;
  const group = sales.find(({ event }) => event._id === eventId);
  return {
    sold: group?.items.length ?? 0,
    revenue: group?.totals.revenue ?? 0,
    payout: group?.totals.payout ?? 0,
    paid: !!group?.paid,
  };
}

/** "3 verkauft · du bekommst 12,50 €", or what was paid out, or the fee still to pay */
export function soldText({ sold, payout, paid }: SoldSoFar): string {
  const key = paid
    ? payout < 0
      ? 'shortFeePaid'
      : 'shortPaid'
    : payout < -0.005
      ? 'shortFee'
      : 'short';
  return i18n.t(`soFar.${key}`, {
    ns: 'sales',
    sold,
    amount: formatPrice(Math.abs(payout)),
  });
}
