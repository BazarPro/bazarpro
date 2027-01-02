import { commissionOf } from '../shared/commission';
import { feeCapCredit } from '../shared/feeCap';
import type { GroupFees } from '../shared/feeGroups';

/**
 * What a seller gets when everything is sold at its price: each commission to the cent like a
 * sale, the fee per item, both up to the cap.
 */
export function highestPayout(
  prices: number[],
  { commission, minCommission, intakeFee = 0, maxFeesPerSeller }: GroupFees
): { revenue: number; fees: number; payout: number } {
  const cents = (euro: number) => Math.round(euro * 100);
  const sum = (amounts: number[]) => amounts.reduce((total, one) => total + cents(one), 0) / 100;
  const revenue = sum(prices);
  const full = sum(
    prices.flatMap((price) => [commissionOf(price, commission, minCommission), intakeFee])
  );
  const fees = (cents(full) - cents(feeCapCredit(full, maxFeesPerSeller))) / 100;
  return { revenue, fees, payout: (cents(revenue) - cents(fees)) / 100 };
}
