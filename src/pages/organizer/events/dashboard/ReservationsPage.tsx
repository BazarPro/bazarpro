import { Mail, PackageCheck, PackageOpen, Printer, ShoppingBag, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { EventNotFound } from '../../../../components/events/EventNotFound';
import { SortMarkBadge } from '../../../../components/sellers/SortMarkBadge';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { ConfirmDialog } from '../../../../components/ui/confirm-dialog';
import { EmptyState } from '../../../../components/ui/empty-state';
import { PageSkeleton } from '../../../../components/ui/loading';
import { Notice } from '../../../../components/ui/notice';
import { PageHeader } from '../../../../components/ui/page-header';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { api } from '../../../../lib/api/functions';
import { useMutation, useQuery } from '../../../../lib/api/react';
import type { Id, TeamReservation } from '../../../../lib/api/types';
import { getUserFacingErrorMessage } from '../../../../lib/errors';
import { itemsToPack } from '../../../../lib/packingList';
import { formatDateTimeDE, formatPrice } from '../../../../lib/utils';
import { resolveEventFeatures } from '../../../../shared/eventFeatures';

/** What visitors reserved online (#430): pack it by pickup number, the cash desk hands it out. */
export function ReservationsPage() {
  const { t } = useTranslation('organizer');
  const eventId = useParams().eventId as Id<'events'>;
  const { isLoading, canManage, isAdmin, can } = useEventAccess(eventId);
  const mayOpen = canManage || isAdmin;
  const event = useQuery(api.events.getEvent, mayOpen ? { id: eventId } : 'skip');
  const list = useQuery(api.reservations.listForTeam, mayOpen ? { eventId } : 'skip');
  const [printing, setPrinting] = useState(false);

  if (isLoading) return <PageSkeleton />;
  if (!mayOpen) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;
  if (event === null) return <EventNotFound />;
  if (!event || !list) return <PageSkeleton />;

  const on = resolveEventFeatures(event).reservations;
  const open = list.reservations.filter((reservation) => !reservation.closedAs);
  const toPack = open.filter((reservation) => !reservation.packedAt);
  const packed = open.filter((reservation) => reservation.packedAt);
  const ended = list.reservations.filter((reservation) => reservation.closedAs);
  // Packed, but nobody came: the items still lie in the bag
  const toUnpack = ended.filter(
    (reservation) => reservation.packedAt && reservation.closedAs !== 'pickedUp'
  );
  const card = (reservation: TeamReservation) => (
    <ReservationCard key={reservation._id} reservation={reservation} maySell={can('sale')} />
  );

  const print = async () => {
    setPrinting(true);
    try {
      const { downloadPackingList } = await import('../../../../lib/packingListPdf');
      await downloadPackingList(event.title, list.pickupUntil, toPack.length > 0 ? toPack : open);
    } catch {
      toast.error(t('reservations.printFailed'));
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="page-wide space-y-6">
      <PageHeader
        title={t('reservations.title')}
        description={t('reservations.pickupUntil', { time: formatDateTimeDE(list.pickupUntil) })}
        actions={
          open.length > 0 && (
            <Button variant="outline" disabled={printing} onClick={() => void print()}>
              <Printer aria-hidden />
              {t('reservations.print')}
            </Button>
          )
        }
      />
      {!on && (
        <Notice
          action={
            <Button variant="outline" size="sm" asChild>
              <Link to={`/events/view/${eventId}/settings?tab=sale`}>
                {t('reservations.openSettings')}
              </Link>
            </Button>
          }
        >
          {t('reservations.off')}
        </Notice>
      )}
      {list.pending > 0 && <Notice>{t('reservations.pending', { count: list.pending })}</Notice>}
      {toUnpack.length > 0 && (
        <Section title={t('reservations.toUnpack')} count={toUnpack.length}>
          {toUnpack.map(card)}
        </Section>
      )}
      {open.length === 0 && on && (
        <EmptyState
          icon={ShoppingBag}
          title={t('reservations.none')}
          text={t('reservations.noneText')}
        />
      )}
      {toPack.length > 0 && (
        <Section title={t('reservations.toPack')} count={toPack.length}>
          {toPack.map(card)}
        </Section>
      )}
      {packed.length > 0 && (
        <Section title={t('reservations.packed')} count={packed.length}>
          {packed.map(card)}
        </Section>
      )}
      {ended.length > toUnpack.length && (
        <details className="group">
          <summary className="cursor-pointer rounded-md py-2 text-lg font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {t('reservations.ended')}{' '}
            <span className="font-normal text-muted-foreground">
              {ended.length - toUnpack.length}
            </span>
          </summary>
          <ul className="mt-3 divide-y rounded-xl border bg-card text-sm">
            {ended
              .filter((reservation) => !toUnpack.includes(reservation))
              .map((reservation) => (
                <li key={reservation._id} className="flex items-baseline gap-3 px-4 py-3">
                  <span className="w-8 shrink-0 font-bold tabular-nums">{reservation.number}</span>
                  <span className="min-w-0 flex-1 truncate">{reservation.name}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {t(`reservations.end.${reservation.closedAs ?? 'expired'}`)}
                  </span>
                </li>
              ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">
        {title} <span className="font-normal text-muted-foreground">{count}</span>
      </h2>
      <div className="grid items-start gap-4 lg:grid-cols-2">{children}</div>
    </section>
  );
}

function ReservationCard({
  reservation,
  maySell,
}: {
  reservation: TeamReservation;
  /** Taking something out of a reservation puts it on sale: as the backend decides */
  maySell: boolean;
}) {
  const { t } = useTranslation('organizer');
  const setPacked = useMutation(api.reservations.setPacked);
  const cancel = useMutation(api.reservations.cancelForTeam);
  const release = useMutation(api.reservations.releaseItem);
  const [busy, setBusy] = useState(false);
  const { closedAs, number } = reservation;
  const packed = !!reservation.packedAt;
  // Ended without a pickup: everything goes back to its place
  const items = closedAs
    ? reservation.items.filter((item) => item.releasedAs === 'closed')
    : itemsToPack(reservation);
  const lost = closedAs ? 0 : reservation.items.length - items.length;
  const total = items.reduce((sum, item) => sum + (item.price ?? 0), 0);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      aria-label={t('reservations.cardLabel', { number, name: reservation.name })}
      className="overflow-hidden rounded-xl border bg-card shadow-xs"
    >
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <span className="flex h-12 min-w-12 items-center justify-center rounded-lg bg-primary/10 px-2 text-2xl font-bold tabular-nums text-primary">
          {number}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{reservation.name}</h3>
          <p className="text-sm text-muted-foreground">
            {t('reservations.items', { count: items.length })}
            {!closedAs && ` · ${formatPrice(total)} €`}
          </p>
        </div>
        {reservation.email && (
          <Button variant="ghost" size="icon" asChild>
            <a
              href={`mailto:${reservation.email}`}
              aria-label={t('reservations.write', { name: reservation.name })}
            >
              <Mail aria-hidden />
            </a>
          </Button>
        )}
        {closedAs && <Badge variant="secondary">{t(`reservations.end.${closedAs}`)}</Badge>}
      </header>
      <ul className="divide-y text-sm">
        {items.map((item, index) => (
          <li key={item.productId ?? index} className="flex items-center gap-3 px-4 py-2">
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 font-medium">{item.title}</p>
              <p className="text-muted-foreground">
                {[
                  item.locationLabel,
                  item.sellerNumber !== undefined &&
                    t('reservations.seller', { number: item.sellerNumber }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {item.internalNote && <p className="text-muted-foreground">{item.internalNote}</p>}
            </div>
            {/* Below each other on phones, so the title keeps its room */}
            <div className="flex shrink-0 items-center gap-3 max-sm:flex-col max-sm:items-end max-sm:gap-1">
              {item.sortCode !== undefined && <SortMarkBadge code={item.sortCode} />}
              {!closedAs && item.price !== undefined && (
                <span className="tabular-nums">{formatPrice(item.price)} €</span>
              )}
            </div>
            {!closedAs && maySell && item.productId && (
              <ConfirmDialog
                trigger={
                  <Button
                    variant="ghost"
                    size="icon"
                    className="-mr-2 shrink-0"
                    disabled={busy}
                    aria-label={t('reservations.release', { title: item.title })}
                  >
                    <X aria-hidden />
                  </Button>
                }
                title={t('reservations.releaseTitle')}
                description={t('reservations.releaseText', { title: item.title })}
                confirmLabel={t('reservations.releaseConfirm')}
                destructive
                onConfirm={() =>
                  void run(() =>
                    release({
                      reservationId: reservation._id,
                      productId: item.productId as Id<'products'>,
                    })
                  )
                }
              />
            )}
          </li>
        ))}
      </ul>
      {lost > 0 && (
        <p className="border-t px-4 py-2 text-sm text-muted-foreground">
          {t('reservations.lost', { count: lost })}
        </p>
      )}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
        <Button
          variant={packed ? 'outline' : 'default'}
          disabled={busy}
          onClick={() =>
            void run(() => setPacked({ reservationId: reservation._id, packed: !packed }))
          }
        >
          {packed ? <PackageOpen aria-hidden /> : <PackageCheck aria-hidden />}
          {t(
            closedAs
              ? 'reservations.unpacked'
              : packed
                ? 'reservations.notPacked'
                : 'reservations.markPacked'
          )}
        </Button>
        {!closedAs && maySell && (
          <ConfirmDialog
            trigger={
              <Button variant="ghost" disabled={busy}>
                {t('reservations.cancel')}
              </Button>
            }
            title={t('reservations.cancelTitle', { number })}
            description={t('reservations.cancelText')}
            confirmLabel={t('reservations.cancel')}
            destructive
            onConfirm={() => void run(() => cancel({ reservationId: reservation._id }))}
          />
        )}
      </footer>
    </article>
  );
}
