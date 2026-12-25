import { useQuery } from '../../../../lib/api/react';
import type { FunctionReturnType } from '../../../../lib/api/types';
import { HandCoins } from 'lucide-react';
import { api } from '../../../../lib/api/functions';
import type { Id } from '../../../../lib/api/types';
import { Badge } from '../../../../components/ui/badge';
import { formatPrice } from '../../../../lib/utils';
import { useTranslation } from 'react-i18next';
import { dateLocale } from '../../../../i18n/format';
import { OfferDecision } from './OfferDecision';

type OfferView = FunctionReturnType<typeof api.offers.getOffersForProduct>[number];

/** Seller side of online price offers: accept or reject open offers. */
export function PublicProductOffersForSeller({
  productId,
  price,
}: {
  productId: Id<'products'>;
  /** What the item costs now */
  price: number;
}) {
  const { t } = useTranslation('product');
  const offers = useQuery(api.offers.getOffersForProduct, { productId });
  if (!offers || offers.length === 0) return null;
  return (
    <div className="space-y-3 border-t pt-4">
      <OfferListHeader count={offers.length} />
      <p className="text-sm text-muted-foreground">{t('sellerOffers.hint')}</p>
      <OfferList offers={offers} price={price} canRespond />
    </div>
  );
}

export function OfferListHeader({ count }: { count: number }) {
  const { t } = useTranslation('product');
  return (
    <div className="flex items-center gap-2">
      <HandCoins className="h-4 w-4 text-primary" />
      <h4 className="font-semibold">{t('sellerOffers.title')}</h4>
      <Badge variant="secondary" className="ml-auto">
        {count}
      </Badge>
    </div>
  );
}

/** Open and accepted offers; with `canRespond` they can be accepted or rejected. */
export function OfferList({
  offers,
  price,
  canRespond,
}: {
  offers: OfferView[];
  price: number;
  canRespond: boolean;
}) {
  const { t } = useTranslation('product');
  const openOffers = offers.filter((offer) => offer.status === 'pending').length;

  return (
    <ul className="space-y-2">
      {offers.map((offer) => (
        <li key={offer._id} className="rounded-xl border p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold">{formatPrice(offer.amount)} €</div>
              <div className="text-xs text-muted-foreground">
                {t('sellerOffers.from', {
                  name: offer.buyerName,
                  date: new Date(offer.createdAt).toLocaleDateString(dateLocale()),
                })}
                {offer.proposedAmount !== undefined &&
                  ` · ${t('sellerOffers.proposed', { amount: formatPrice(offer.proposedAmount) })}`}
              </div>
            </div>
            {offer.status === 'accepted' ? (
              <Badge>{t('sellerOffers.accepted')}</Badge>
            ) : !canRespond ? (
              <Badge variant="secondary">{t('sellerOffers.open')}</Badge>
            ) : (
              <OfferDecision offer={offer} price={price} hasOthers={openOffers > 1} />
            )}
          </div>
          {offer.message && (
            <p className="text-sm text-muted-foreground italic">„{offer.message}“</p>
          )}
        </li>
      ))}
    </ul>
  );
}
