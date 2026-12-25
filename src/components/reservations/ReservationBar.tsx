import { ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Id } from '../../lib/api/types';
import { useReservationBasket } from '../../lib/reservationBasket';
import { formatPrice } from '../../lib/utils';
import { discountedPrice } from '../../shared/eventFeatures';
import { Button } from '../ui/button';
import { StickyActionBar } from '../ui/sticky-action-bar';
import { ReservationDialog, type ReservableItem } from './ReservationDialog';

/** What the visitor chose, always in reach at the lower edge; opens the form to reserve it. */
export function ReservationBar({
  eventId,
  items,
}: {
  eventId: Id<'events'>;
  /** The items of the bazaar; `free`: can be reserved right now */
  items: (ReservableItem & { free: boolean })[];
}) {
  const { t } = useTranslation('reservations');
  const basket = useReservationBasket(eventId);
  const [open, setOpen] = useState(false);
  const chosen = items.filter((item) => basket.includes(item._id));
  const free = chosen.filter((item) => item.free);
  const total = free.reduce(
    (sum, item) => sum + discountedPrice(item.price, item.discountPercent),
    0
  );

  // The dialog stays for its last page, when the selection was just reserved
  return (
    <>
      {chosen.length > 0 && (
        <StickyActionBar variant="form" className="mt-6 justify-between">
          <p className="min-w-0 text-sm" aria-live="polite">
            <span className="font-semibold">{t('bar.count', { count: free.length })}</span>
            <span className="block text-muted-foreground">{formatPrice(total)} €</span>
          </p>
          <Button type="button" size="lg" onClick={() => setOpen(true)}>
            <ShoppingBag aria-hidden />
            {t('bar.open')}
          </Button>
        </StickyActionBar>
      )}
      <ReservationDialog
        eventId={eventId}
        items={free}
        gone={chosen.filter((item) => !item.free)}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}
