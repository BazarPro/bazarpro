import { useTranslation } from 'react-i18next';
import { dateLocale } from '../../../../../i18n/format';
import type { Claim } from '../../../../../lib/checkout';
import { formatPrice } from '../../../../../lib/utils';

/** The question to the buyer: is the item promised to them? */
export function useClaimQuestion() {
  const { t } = useTranslation('organizer', { keyPrefix: 'checkout.claim' });
  return (claim: Claim) => {
    if (claim.kind === 'agreed') {
      const { name, code } = claim;
      const price = formatPrice(claim.price);
      return code ? t('agreed', { name, price, code }) : t('agreedNoCode', { name, price });
    }
    if (claim.number !== undefined) return t('held', { number: claim.number, name: claim.name });
    return t('pending', {
      time: new Date(claim.until).toLocaleTimeString(dateLocale(), {
        hour: '2-digit',
        minute: '2-digit',
      }),
    });
  };
}
