import { ChevronRight, Search, ShoppingBag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { BackButton } from '../../components/navigation/BackButton';
import { ReservationCard } from '../../components/reservations/ReservationCard';
import { Seo } from '../../components/seo/Seo';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { PageSkeleton } from '../../components/ui/loading';
import { PageHeader } from '../../components/ui/page-header';
import { formatDayTime } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import type { Id, MyReservation } from '../../lib/api/types';
import { formatDateRangeDE } from '../../lib/utils';

const LOOK = {
  pending: 'warning',
  confirmed: 'default',
  packed: 'success',
  pickedUp: 'success',
  cancelled: 'secondary',
  team: 'secondary',
  expired: 'secondary',
  lost: 'secondary',
} as const satisfies Record<MyReservation['status'], string>;

const isOpen = ({ status }: MyReservation) =>
  status === 'pending' || status === 'confirmed' || status === 'packed';

/**
 * What the account reserved at bazaars (#493): found by its confirmed address, so also what
 * was reserved without signing in.
 */
export function MyReservationsPage() {
  const { t } = useTranslation('reservations');
  const reservations = useQuery(api.reservations.getMine, {});
  return (
    <div className="page-wide space-y-6">
      <Seo title={t('mine.title')} noIndex />
      <PageHeader title={t('mine.title')} />
      {reservations === undefined ? (
        <PageSkeleton variant="list" />
      ) : reservations.length === 0 ? (
        <EmptyState icon={ShoppingBag} title={t('mine.none')} text={t('mine.noneText')}>
          <Button asChild variant="outline">
            <Link to="/browse-events">
              <Search /> {t('mine.find')}
            </Link>
          </Button>
        </EmptyState>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {reservations.map((reservation) => (
            <li key={reservation._id}>
              <Entry reservation={reservation} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Entry({ reservation }: { reservation: MyReservation }) {
  const { t } = useTranslation('reservations');
  const open = isOpen(reservation);
  return (
    <Link
      to={`/my-reservations/${reservation._id}`}
      className="flex h-full items-center gap-4 rounded-xl border bg-card p-4 shadow-xs outline-none transition-colors hover:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring"
    >
      {open && reservation.number !== undefined && (
        <span className="flex min-w-14 shrink-0 flex-col items-center rounded-lg bg-primary/10 px-3 py-2">
          <span className="text-xs">{t('mine.number')}</span>
          <span className="text-2xl font-bold tabular-nums text-primary">{reservation.number}</span>
        </span>
      )}
      <span className="min-w-0 flex-1 space-y-1">
        <span className="block font-semibold wrap-anywhere">{reservation.eventTitle}</span>
        <span className="block text-sm text-muted-foreground">
          {open
            ? t('mine.until', { time: formatDayTime(reservation.pickupUntil) })
            : formatDateRangeDE(reservation.startDate, reservation.endDate)}
        </span>
        <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Badge variant={LOOK[reservation.status]}>{t(`mine.status.${reservation.status}`)}</Badge>
          {t('mine.items', { count: reservation.itemCount })}
        </span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}

/** One of them, as behind the link of its mail. */
export function MyReservationPage() {
  const { t } = useTranslation('reservations');
  const reservationId = useParams().reservationId as Id<'reservations'>;
  const reservation = useQuery(api.reservations.getMyReservation, { reservationId });
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Seo title={t('page.title')} noIndex />
      <BackButton variant="ghost" fallbackPath="/my-reservations" />
      <h1 className="text-2xl font-bold tracking-tight">{t('page.title')}</h1>
      {reservation === undefined ? (
        <PageSkeleton variant="detail" />
      ) : reservation === null ? (
        <EmptyState title={t('page.unknown')} text={t('mine.unknownText')} />
      ) : (
        <ReservationCard reservation={reservation} by={{ reservationId }} />
      )}
    </div>
  );
}
