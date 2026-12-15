/**
 * The commission of a sale as the backend books it (SellerFees::commission_of in
 * backend/src/modules/fee_groups.rs): the percentage of the price in cents, halves rounded
 * up, at least `least` € per sold item (features.minCommission, #362) and never more than
 * the price. In whole numbers, because floats put e.g. 15 % of 4,10 € just below the half
 * cent.
 */
export function commissionOf(price: number, percent: number, least = 0): number {
  // Prices have two decimals; six for the percentage are more than any event has
  const SCALE = 1_000_000;
  const cents = Math.round(price * 100);
  const scaled = cents * Math.round(percent * SCALE);
  const divisor = 100 * SCALE;
  const percentage = Math.floor((scaled + divisor / 2) / divisor);
  return Math.max(percentage, Math.min(Math.round(least * 100), cents)) / 100;
}

/** Whether the least commission decides, not the percentage. */
export function leastCommissionApplies(price: number, percent: number, least = 0): boolean {
  return commissionOf(price, percent, least) > commissionOf(price, percent);
}
