import { describe, expect, it } from 'vitest';
import { highestPayout } from './highestPayout';

describe('the most a seller can get', () => {
  it('takes commission and fee per item off', () => {
    expect(highestPayout([10, 5.5], { commission: 10, intakeFee: 0.5 })).toEqual({
      revenue: 15.5,
      fees: 2.55,
      payout: 12.95,
    });
  });

  it('knows the least commission and the cap', () => {
    expect(highestPayout([1, 100], { commission: 10, minCommission: 0.5 }).fees).toBe(10.5);
    expect(highestPayout([1, 100], { commission: 10, maxFeesPerSeller: 5 }).payout).toBe(96);
  });

  it('is below zero when the fees are more than the prices', () => {
    expect(highestPayout([0.5], { commission: 0, intakeFee: 1 }).payout).toBe(-0.5);
    expect(highestPayout([], { commission: 10 }).payout).toBe(0);
  });
});
