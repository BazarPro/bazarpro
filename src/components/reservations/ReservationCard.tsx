import { FileDown } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { ConfirmDialog } from '../ui/confirm-dialog';
import { Notice } from '../ui/notice';
import { useNowPassing } from '../../hooks/useNowPassing';
import { dateLocale, formatDayTime } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { BuyerReceipt, PublicReservation, ReservationKey } from '../../lib/api/types';
import { RESERVATIONS_KEPT_DAYS } from '../../lib/reservationBasket';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { formatDateRangeDE, formatPrice } from '../../lib/utils';

function isOver(status: PublicReservation['status']) {
  return status !== 'pending' && status !== 'confirmed' && status !== 'packed';
}

/**
 * One reservation for the person: confirm, the pickup number, cancel, and the receipt once it
 * was picked up (#493). Confirming takes a click, as mail scanners open every link.
 */
export function ReservationCard({
  reservation,
  by,
}: {
  reservation: PublicReservation;
  by: ReservationKey;
}) {
  const { t } = useTranslation('reservations');
  const confirm = useMutation(api.reservations.confirm);
  const cancel = useMutation(api.reservations.cancel);
  const [busy, setBusy] = useState(false);
  const { event, number, receipt } = reservation;
  // With a receipt it says what was bought and for how much; the rest is what stayed behind
  const items = receipt
    ? reservation.items.filter((item) => item.releasedAs !== 'pickedUp')
    : reservation.items;
  const until = reservation.status === 'pending' ? reservation.confirmBy : reservation.pickupUntil;
  const now = useNowPassing([until]);
  // Out of time while the page is open
  const status = !isOver(reservation.status) && now >= until ? 'expired' : reservation.status;

  const run = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await action();
      if (done) toast.success(done);
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="space-y-5 rounded-xl border bg-card p-5 shadow-xs sm:p-6">
      {status === 'pending' && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{t('page.confirmTitle')}</h2>
          <p className="text-sm">
            {t('page.confirmText', {
              time: new Date(until).toLocaleTimeString(dateLocale(), {
                hour: '2-digit',
                minute: '2-digit',
              }),
            })}
          </p>
          <Button
            size="lg"
            className="w-full"
            disabled={busy}
            onClick={() => void run(() => confirm(by))}
          >
            {t('page.confirm')}
          </Button>
        </section>
      )}
      {(status === 'confirmed' || status === 'packed') && (
        <section aria-live="polite" className="space-y-1 rounded-lg bg-primary/10 p-5 text-center">
          <h2 className="text-sm font-medium">{t('page.number')}</h2>
          <p className="text-5xl font-bold tabular-nums text-primary">{number}</p>
          <p className="text-sm">{t('page.numberText')}</p>
        </section>
      )}
      {status === 'packed' && <Notice variant="success">{t('page.packed')}</Notice>}
      {isOver(status) && <Notice>{t(`page.over.${status as 'expired'}`)}</Notice>}

      <dl className="space-y-3 text-sm">
        <div>
          <dt className="text-muted-foreground">{t('page.when')}</dt>
          <dd>
            <Link
              to={`/public-events/${event._id}`}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {event.title}
            </Link>
            <span className="block">{formatDateRangeDE(event.startDate, event.endDate)}</span>
          </dd>
        </div>
        {event.place && (
          <div>
            <dt className="text-muted-foreground">{t('page.where')}</dt>
            <dd>{event.place}</dd>
          </div>
        )}
        {!isOver(status) && (
          <div>
            <dt className="text-muted-foreground">{t('page.pickup')}</dt>
            <dd className="font-medium">{formatDayTime(reservation.pickupUntil)}</dd>
          </div>
        )}
      </dl>

      {receipt && (
        <Receipt receipt={{ ...receipt, eventTitle: event.title, eventPlace: event.place }} />
      )}

      {items.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm text-muted-foreground">
            {t(receipt ? 'receipt.left' : 'page.items')}
          </h2>
          <ul className="divide-y rounded-lg border text-sm">
            {items.map((item, index) => (
              <li key={index} className="flex items-baseline justify-between gap-3 px-3 py-2.5">
                <span
                  className={`min-w-0 wrap-anywhere ${item.releasedAs ? 'text-muted-foreground' : 'font-medium'}`}
                >
                  {item.title}
                </span>
                <span className="shrink-0 tabular-nums">
                  {item.releasedAs ? (
                    <span className="text-muted-foreground">
                      {t(`page.released.${item.releasedAs}`)}
                    </span>
                  ) : (
                    item.price !== undefined && `${formatPrice(item.price)} €`
                  )}
                </span>
              </li>
            ))}
            {!isOver(status) && (
              <li className="flex justify-between gap-3 px-3 py-2.5 font-semibold">
                <span>{t('page.total')}</span>
                <span className="tabular-nums">{formatPrice(reservation.total)} €</span>
              </li>
            )}
          </ul>
        </section>
      )}

      {!isOver(status) && (
        <ConfirmDialog
          trigger={
            <Button variant="outline" className="w-full" disabled={busy}>
              {t('page.cancel')}
            </Button>
          }
          title={t('page.cancelTitle')}
          description={t('page.cancelText')}
          confirmLabel={t('page.cancel')}
          destructive
          onConfirm={() => void run(() => cancel(by), t('page.cancelled'))}
        />
      )}
    </article>
  );
}

/** What was paid, when and how, to keep as a PDF. */
function Receipt({ receipt }: { receipt: BuyerReceipt }) {
  const { t } = useTranslation('reservations');
  const [busy, setBusy] = useState(false);
  const direct = receipt.items.every((item) => item.directSale);
  const save = async () => {
    setBusy(true);
    try {
      // The PDF library only for who wants one
      const { downloadReceipt } = await import('../../lib/receiptPdf');
      await downloadReceipt(receipt);
    } catch {
      toast.error(t('receipt.failed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-3" aria-labelledby="receipt-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="receipt-title" className="font-semibold">
          {t('receipt.title')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t('receipt.number', { number: receipt.number })}
        </p>
      </div>
      <ul className="divide-y rounded-lg border text-sm">
        {receipt.items.map((item, index) => (
          <li key={index} className="flex items-baseline justify-between gap-3 px-3 py-2.5">
            <span className="min-w-0 font-medium wrap-anywhere">
              {item.title}
              {item.listPrice !== undefined && (
                <span className="block text-xs font-normal text-muted-foreground">
                  {t(
                    item.discountPercent
                      ? 'receipt.discounted'
                      : item.agreed
                        ? 'receipt.agreed'
                        : 'receipt.reduced',
                    { price: formatPrice(item.listPrice), percent: item.discountPercent }
                  )}
                </span>
              )}
            </span>
            <span className="shrink-0 tabular-nums">{formatPrice(item.amount)} €</span>
          </li>
        ))}
        <li className="flex justify-between gap-3 px-3 py-2.5 font-semibold">
          <span>{t('receipt.total')}</span>
          <span className="tabular-nums">{formatPrice(receipt.total)} €</span>
        </li>
      </ul>
      <p className="text-sm text-muted-foreground">
        {t(`receipt.paid.${direct ? 'direct' : receipt.paymentMethod}`, {
          time: formatDayTime(receipt.soldAt),
        })}
      </p>
      <Button variant="outline" className="w-full" disabled={busy} onClick={() => void save()}>
        <FileDown aria-hidden />
        {t('receipt.save')}
      </Button>
      <p className="text-xs text-muted-foreground">
        {t('receipt.keep', { days: RESERVATIONS_KEPT_DAYS })}
      </p>
    </section>
  );
}
