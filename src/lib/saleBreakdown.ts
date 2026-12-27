import type { SaleInfo } from './api/types';
import i18n from '../i18n';

/**
 * What the seller has from a sale: the payout of the bazaar, or at a direct sale the
 * price the buyer paid them less the commission they paid at the desk.
 */
export function sellerKeeps(
  sale: Pick<SaleInfo, 'directSale' | 'totalAmount' | 'commission' | 'payout'>
): number {
  return sale.directSale ? sale.totalAmount - sale.commission : sale.payout;
}

/** Short label for how the paid price came about. */
export function priceSourceLabel(sale: SaleInfo): string | null {
  const t = i18n.getFixedT(null, 'product');
  if (sale.priceSource === 'offer') return t('price.offer');
  if (sale.priceSource === 'negotiated') return t('price.negotiated');
  if (sale.discountPercent) return t('price.discount', { percent: sale.discountPercent });
  return null;
}
