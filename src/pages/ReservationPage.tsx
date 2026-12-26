import { useTranslation } from 'react-i18next';
import { ReservationCard } from '../components/reservations/ReservationCard';
import { Seo } from '../components/seo/Seo';
import { EmptyState } from '../components/ui/empty-state';
import { PageSkeleton } from '../components/ui/loading';
import { useLinkToken } from '../hooks/useLinkToken';
import { api } from '../lib/api/functions';
import { useQuery } from '../lib/api/react';

/** Behind the link of the reservation mails (#430): confirm, the pickup number, cancel. */
export function ReservationPage() {
  const { t } = useTranslation('reservations');
  const token = useLinkToken();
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
        <ReservationCard reservation={reservation} by={{ token }} />
      )}
    </div>
  );
}
