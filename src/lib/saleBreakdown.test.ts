import { describe, expect, it } from 'vitest';
import type { SaleInfo } from './api/types';
import { priceSourceLabel, sellerKeeps } from './saleBreakdown';

const sale = (overrides: Partial<SaleInfo>): SaleInfo => ({
  listPrice: 200,
  priceSource: 'list',
  totalAmount: 200,
  commission: 20,
  payout: 180,
  directSale: false,
  soldAt: 0,
  ...overrides,
});

describe('sellerKeeps', () => {
  it('uses the recorded payout for a regular sale', () => {
    expect(sellerKeeps(sale({ payout: 185 }))).toBe(185);
  });

  it('deducts the commission from a direct payment', () => {
    expect(sellerKeeps(sale({ directSale: true, payout: 0 }))).toBe(180);
  });
});

describe('priceSourceLabel', () => {
  it('labels offers, negotiated prices and discounts', () => {
    expect(priceSourceLabel(sale({ priceSource: 'negotiated' }))).toBe('VB verhandelt');
    expect(priceSourceLabel(sale({ priceSource: 'offer' }))).toBe('Preisvorschlag');
    expect(priceSourceLabel(sale({ discountPercent: 20 }))).toBe('−20 % Rabatt');
    expect(priceSourceLabel(sale({}))).toBeNull();
  });
});
