import { describe, expect, it } from 'vitest';
import { itemEarnings } from './itemEarnings';

describe('itemEarnings', () => {
  it('takes commission and the fee per item from the price', () => {
    expect(itemEarnings(10, { commission: 15 })).toEqual({ keeps: 8.5, fees: 1.5 });
    expect(itemEarnings(10, { commission: 15, features: { intakeFee: 0.5 } })).toEqual({
      keeps: 8,
      fees: 2,
    });
  });

  it('knows the least commission and fees above the price', () => {
    expect(itemEarnings(2, { commission: 10, features: { minCommission: 1 } })?.fees).toBe(1);
    expect(itemEarnings(1, { commission: 0, features: { intakeFee: 2 } })?.keeps).toBe(-1);
  });

  it('says nothing without a price or where sellers pay different fees', () => {
    expect(itemEarnings(NaN, { commission: 10 })).toBeUndefined();
    expect(itemEarnings(0, { commission: 10 })).toBeUndefined();
    const group = { id: 'g', label: 'Verein', commission: 5, assignment: 'manual' as const };
    expect(itemEarnings(10, { commission: 10, features: { feeGroups: [group] } })).toBeUndefined();
  });
});
