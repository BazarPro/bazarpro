import { ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../../../components/ui/dialog';
import { Input } from '../../../../../components/ui/input';
import { Notice } from '../../../../../components/ui/notice';
import type { CartEntry, CartPickup } from '../../../../../lib/checkout';
import type { DeskReservation } from './desk';

/** The number itself first, then whoever has the text in their name or number. */
function matching(reservations: DeskReservation[], search: string): DeskReservation[] {
  const wanted = search.trim().toLowerCase();
  if (!wanted) return reservations;
  const exact = reservations.filter(({ number }) => String(number) === wanted);
  if (exact.length > 0) return exact;
  return reservations.filter(
    ({ number, name }) => String(number).startsWith(wanted) || name.toLowerCase().includes(wanted)
  );
}

/** Finds what somebody reserved online by the pickup number and puts it into the cart. */
export function CallUpReservation({
  reservations,
  onCallUp,
  returnFocus,
}: {
  reservations: DeskReservation[];
  onCallUp: (reservation: DeskReservation) => void;
  /** With a hand scanner: not back to the button, which the next scan would press */
  returnFocus?: () => void;
}) {
  const { t } = useTranslation('organizer');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const found = matching(reservations, search);
  const choose = (reservation: DeskReservation) => {
    onCallUp(reservation);
    setOpen(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setSearch('');
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="w-full max-lg:mt-2">
          <ShoppingBag aria-hidden />
          {t('checkout.reservation.open')}
          {reservations.length > 0 && (
            <span className="text-muted-foreground">({reservations.length})</span>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[90dvh] grid-rows-[auto_auto_minmax(0,1fr)] sm:max-w-md"
        onCloseAutoFocus={(event) => {
          if (!returnFocus) return;
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('checkout.reservation.title')}</DialogTitle>
          <DialogDescription>{t('checkout.reservation.text')}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (search.trim() && found.length === 1) choose(found[0]);
          }}
        >
          <Input
            autoFocus
            autoComplete="off"
            enterKeyHint="go"
            className="h-12 text-lg"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('checkout.reservation.search')}
            aria-label={t('checkout.reservation.search')}
          />
        </form>
        <div className="min-h-0 overflow-y-auto">
          {found.length === 0 ? (
            <p role="status" className="py-2 text-sm text-muted-foreground">
              {reservations.length === 0
                ? t('checkout.reservation.none')
                : t('checkout.reservation.notFound', { search: search.trim() })}
            </p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {found.map((reservation) => (
                <li key={reservation._id}>
                  <button
                    type="button"
                    className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() => choose(reservation)}
                  >
                    <span className="min-w-10 text-center text-xl font-bold tabular-nums text-primary">
                      {reservation.number}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{reservation.name}</span>
                    <span className="shrink-0 text-sm text-muted-foreground">
                      {t('checkout.reservation.items', { count: reservation.productIds.length })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Above the cart: whose reservations are in it, and whether something is left behind. */
export function CalledUp({ cart }: { cart: CartEntry[] }) {
  const { t } = useTranslation('organizer');
  const pickups = new Map<string, CartPickup & { inCart: number }>();
  for (const { pickup } of cart) {
    if (!pickup) continue;
    const inCart = (pickups.get(pickup.id)?.inCart ?? 0) + 1;
    pickups.set(pickup.id, { ...pickup, inCart });
  }
  return [...pickups.values()].map(({ id, number, name, count, inCart }) => (
    <Notice key={id} icon={ShoppingBag} variant={inCart < count ? 'warning' : 'default'}>
      {inCart < count
        ? t('checkout.reservation.some', { number, name, inCart, count })
        : t('checkout.reservation.all', { number, name, count })}
    </Notice>
  ));
}
