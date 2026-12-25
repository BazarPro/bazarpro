import { describe, expect, it } from 'vitest';
import { quickAmounts } from './quickAmounts';

describe('quickAmounts', () => {
  it.each([
    // Cents
    [0.5, [1, 5, 10]],
    [3.5, [4, 5, 10]],
    [4.8, [5, 10, 20]],
    [7.49, [8, 10, 20]],
    [12.3, [13, 15, 20]],
    [19.99, [20, 50]],
    [99.5, [100, 200]],
    // Round sums: the sum itself is "exact"
    [5, [10, 20, 50]],
    [10, [20, 50]],
    [13, [15, 20, 50]],
    [20, [50, 100, 200]],
    [35, [40, 50, 100]],
    [100, [200, 500]],
    [200, [250, 500]],
    // Three and four digits
    [230, [250, 300, 400]],
    [990.5, [1000, 1050]],
    [1430, [1450, 1500, 1600]],
    [1430.5, [1450, 1500, 1600]],
    [2000, [2050, 2100]],
  ])('%d € → %j', (due, amounts) => {
    expect(quickAmounts(due)).toEqual(amounts);
  });

  it('offers a few different whole amounts, each above the sum', () => {
    for (let cents = 1; cents <= 300_000; cents += 7) {
      const due = cents / 100;
      const amounts = quickAmounts(due);
      expect(amounts.length).toBeGreaterThanOrEqual(2);
      expect(amounts.length).toBeLessThanOrEqual(3);
      expect(new Set(amounts).size).toBe(amounts.length);
      if (!amounts.every((amount) => Number.isInteger(amount) && amount > due)) {
        throw new Error(`${due}: ${amounts.join(', ')}`);
      }
    }
  });

  it('offers nothing when nothing is due', () => {
    expect(quickAmounts(0)).toEqual([]);
    expect(quickAmounts(NaN)).toEqual([]);
  });
});
