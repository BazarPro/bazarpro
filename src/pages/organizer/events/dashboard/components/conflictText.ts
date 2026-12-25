import type { TFunction } from 'i18next';
import type { Api } from '../../../../../lib/api/types';
import { formatPrice } from '../../../../../lib/utils';

export type SaleConflict = Api['purchases']['getSaleConflicts']['_returnType'][number];

/** What the desk holds too much: at a direct sale only the commission, older ones lack it */
export const surplusOf = (conflict: SaleConflict) =>
  conflict.directSale ? conflict.taken : conflict.amount;

/** The error code of the backend (purchases.rs) as a text key. */
function reasonKey(reason: string): 'sold' | 'sellerPaid' | 'gone' | 'directSale' | 'other' {
  switch (reason) {
    case 'product.notForSale':
      return 'sold';
    case 'seller.paidOutNoSales':
      return 'sellerPaid';
    case 'notFound.product':
      return 'gone';
    case 'checkout.directSaleMismatch':
      return 'directSale';
    default:
      return 'other';
  }
}

/** Who has how much too much, who gets it back and why (#488), so nobody has to ask. */
export function conflictText(t: TFunction<'organizer'>, conflict: SaleConflict) {
  const surplus = surplusOf(conflict);
  const card = conflict.paymentMethod === 'card';
  const amount = formatPrice(surplus ?? conflict.amount);
  const who = conflict.mine ? 'mine' : conflict.cashier ? 'named' : 'unknown';
  // The buyer of a direct sale paid the seller, who paid the commission at the desk
  const to = conflict.directSale ? 'seller' : 'buyer';
  return {
    surplus:
      surplus === undefined
        ? t(`conflicts.surplus.commission.${who}`, { amount, name: conflict.cashier })
        : t(`conflicts.surplus.${card ? 'card' : 'cash'}.${who}`, {
            amount,
            name: conflict.cashier,
          }),
    giveBack: card
      ? conflict.cardTransactionCode
        ? t(`conflicts.giveBack.sumUp.${to}`, { code: conflict.cardTransactionCode })
        : t(`conflicts.giveBack.card.${to}`)
      : t(`conflicts.giveBack.cash.${to}`),
    why: conflict.validReceipt
      ? conflict.validCashier
        ? t('conflicts.validBy', { number: conflict.validReceipt, name: conflict.validCashier })
        : t('conflicts.valid', { number: conflict.validReceipt })
      : t(`conflicts.reason.${reasonKey(conflict.reason)}`),
    /** Asked before it counts as settled */
    question:
      surplus === undefined
        ? t(`conflicts.refund.commission.${to}`)
        : t(`conflicts.refund.${to}`, { amount }),
    /** Not given back: what that means for the till */
    kept: t(card ? 'conflicts.done.keptCard' : 'conflicts.done.kept', { amount }),
  };
}
