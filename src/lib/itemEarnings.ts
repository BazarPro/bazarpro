import { commissionOf } from '../shared/commission';
import { eventFees, type FeeGroup } from '../shared/feeGroups';

export interface EarningsEvent {
  commission?: number;
  features?: {
    minCommission?: number;
    intakeFee?: number;
    maxFeesPerSeller?: number;
    feeGroups?: FeeGroup[];
  };
}

/**
 * What is left of an item's price when it is sold, and what goes to the organizer: for the
 * line below the price while one types it. Nothing without a price, and nothing where
 * sellers pay different fees: the form does not know their group.
 */
export function itemEarnings(
  price: number,
  event: EarningsEvent
): { keeps: number; fees: number } | undefined {
  if (!(price > 0) || event.commission === undefined || event.features?.feeGroups?.length) {
    return undefined;
  }
  const {
    commission,
    minCommission,
    intakeFee = 0,
  } = eventFees({
    ...event,
    commission: event.commission,
  });
  const fees = commissionOf(price, commission, minCommission) + intakeFee;
  return { keeps: Math.round((price - fees) * 100) / 100, fees: Math.round(fees * 100) / 100 };
}
