import type { api } from './api/functions';
import type { FunctionReturnType } from './api/types';

type SalesGroup = FunctionReturnType<typeof api.purchases.getMySales>[number];

/** What a seller has sold at one bazaar: how many items and for how much, before any fees */
export interface SoldSoFar {
  sold: number;
  revenue: number;
}

export function soldSoFar(
  sales: readonly SalesGroup[] | undefined,
  eventId: string
): SoldSoFar | undefined {
  if (!sales) return undefined;
  const group = sales.find(({ event }) => event._id === eventId);
  return { sold: group?.items.length ?? 0, revenue: group?.totals.revenue ?? 0 };
}
