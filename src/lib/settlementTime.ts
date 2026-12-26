/** Returns, donations and settlements stay possible that long (sales::SETTLEMENT_DAYS) */
const SETTLEMENT_MS = 90 * 24 * 60 * 60 * 1000;

export const settlementEndsAt = (endDate: number) => endDate + SETTLEMENT_MS;
