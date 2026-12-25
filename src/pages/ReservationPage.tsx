import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { Seo } from '../components/seo/Seo';
import { Button } from '../components/ui/button';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { EmptyState } from '../components/ui/empty-state';
import { Notice } from '../components/ui/notice';
import { PageSkeleton } from '../components/ui/loading';
import { useNowPassing } from '../hooks/useNowPassing';
import { dateLocale } from '../i18n/format';
import { api } from '../lib/api/functions';
import { useMutation, useQuery } from '../lib/api/react';
import type { PublicReservation } from '../lib/api/types';
import { getUserFacingErrorMessage } from '../lib/errors';
import { formatDateRangeDE, formatPrice } from '../lib/utils';

const formatDeadline = (at: number) =>
  new Date(at).toLocaleString(dateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });

function isOver(status: PublicReservation['status']) {
  return status !== 'pending' && status !== 'confirmed' && status !== 'packed';
}

/**
 * Behind the link of the reservation mails (#430): confirm, the pickup number, cancel.
 * Confirming takes a click, as mail scanners open every link.
 */
export function ReservationPage() {
  const { t } = useTranslation('reservations');
  const token = useLocation().hash.slice(1);
  const reservation = useQuery(api.reservations.getByToken, token ? { token } : 'skip');
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Seo title={t('page.title')} noIndex />
      <h1 className="text-2xl font-bold tracking-tight">{t('page.title')}</h1>
      {!token || reservation === null ? (
        <EmptyState title={t('page.unknown')} text={t('page.unknownText')} />
      ) : reservation === undefined ? (
        <PageSkeleton variant="detail" />
      ) : (
        <Reservation reservation={reservation} token={token} />
      )}
    </div>
  );
}

function Reservation({ reservation, token }: { reservation: PublicReservation; token: string }) {
  const { t } = useTranslation('reservations');
  const confirm = useMutation(api.reservations.confirm);
  const cancel = useMutation(api.reservations.cancel);
  const [busy, setBusy] = useState(false);
  const { event, items, number } = reservation;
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
            onClick={() => void run(() => confirm({ token }))}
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
            <dd className="font-medium">{formatDeadline(reservation.pickupUntil)}</dd>
          </div>
        )}
      </dl>

      <section className="space-y-2">
        <h2 className="text-sm text-muted-foreground">{t('page.items')}</h2>
        <ul className="divide-y rounded-lg border text-sm">
          {items.map((item, index) => (
            <li key={index} className="flex items-baseline justify-between gap-3 px-3 py-2.5">
              <span className={item.releasedAs ? 'text-muted-foreground' : 'font-medium'}>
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
          onConfirm={() => void run(() => cancel({ token }), t('page.cancelled'))}
        />
      )}
    </article>
  );
}
