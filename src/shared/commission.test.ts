import { describe, expect, it } from 'vitest';
import { commissionOf, leastCommissionApplies } from './commission';

// The same cases as the tests of backend/src/modules/fee_groups.rs
describe('the least commission (#362)', () => {
  it('is a flat amount for cheap items and the percentage above', () => {
    const of = (price: number) => commissionOf(price, 10, 0.5);
    expect(of(1)).toBe(0.5);
    expect(of(4.99)).toBe(0.5);
    expect(of(5)).toBe(0.5);
    expect(of(5.1)).toBe(0.51);
    expect(of(20)).toBe(2);
  });

  it('never takes more than the price', () => {
    expect(commissionOf(0, 10, 0.5)).toBe(0);
    expect(commissionOf(0.3, 10, 0.5)).toBe(0.3);
  });

  it('is the whole commission without a percentage', () => {
    expect(commissionOf(80, 0, 1)).toBe(1);
  });

  it('applies only where it is higher than the percentage', () => {
    expect(leastCommissionApplies(1, 10, 0.5)).toBe(true);
    expect(leastCommissionApplies(5, 10, 0.5)).toBe(false);
    expect(leastCommissionApplies(1, 10)).toBe(false);
  });
});
