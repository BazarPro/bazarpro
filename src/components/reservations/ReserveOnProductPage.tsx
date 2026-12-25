import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { usePublicQuery } from '../../hooks/usePublicQuery';
import { api } from '../../lib/api/functions';
import type { Id } from '../../lib/api/types';
import { useReservationBasket } from '../../lib/reservationBasket';
import { getReservationState, type StoredEventFeatures } from '../../shared/eventFeatures';
import { Button } from '../ui/button';
import { ReserveButton } from './ReserveButton';

/** On the page of an item: choose it, then on to the list where the selection is reserved. */
export function ReserveOnProductPage({
  product,
  listing,
}: {
  product: { _id: Id<'products'>; title: string; sold: boolean };
  listing: {
    eventId: Id<'events'>;
    status: string;
    startDate: number;
    endDate: number;
    features: StoredEventFeatures;
  };
}) {
  const { t } = useTranslation('reservations');
  const reserved = usePublicQuery(
    api.reservations.getReservedProducts,
    listing.features.reservations ? { eventId: listing.eventId } : 'skip'
  )?.includes(product._id);
  const chosen = useReservationBasket(listing.eventId).length;
  const open = getReservationState(listing, Date.now()).open;
  if (reserved === undefined || product.sold || listing.status !== 'available') return null;
  if (!open && !reserved) return null;
  return (
    <div className="flex flex-wrap gap-2">
      <ReserveButton
        eventId={listing.eventId}
        product={product}
        reserved={reserved}
        explained
        className="flex-1"
      />
      {open && chosen > 0 && (
        <Button variant="secondary" className="flex-1" asChild>
          <Link to={`/public-events/${listing.eventId}/products`}>
            {t('bar.view')} ({chosen})
          </Link>
        </Button>
      )}
    </div>
  );
}
