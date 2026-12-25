import { CalendarClock, Hash, MapPin, TicketX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { ErrorState } from '../../../components/ui/error-state';
import { PageSkeleton } from '../../../components/ui/loading';
import { QrCode } from '../../../components/ui/QrCode';
import { usePublicQuery } from '../../../hooks/usePublicQuery';
import { api } from '../../../lib/api/functions';
import { pickupPassUrl } from '../../../lib/pickupPass';
import { formatDateRangeDE, formatDateTimeDE } from '../../../lib/utils';

const GONE = {
  used: ['bearer.usedTitle', 'bearer.usedText'],
  revoked: ['bearer.revokedTitle', 'bearer.revokedText'],
  expired: ['bearer.expiredTitle', 'bearer.expiredText'],
} as const;

/**
 * Where the link of a pickup pass leads (#420): the code to show and what the person needs to
 * get there. Nothing about the seller but the number, nothing about the items.
 */
export function PickupPassPage() {
  const { t } = useTranslation('leftovers');
  const { token = '' } = useParams<{ token: string }>();
  const pass = usePublicQuery(api.pickupPasses.getByToken, { token });

  if (pass === undefined) return <PageSkeleton />;
  if (pass === null || pass.state !== 'valid') {
    const [title, text] = pass
      ? GONE[pass.state as keyof typeof GONE]
      : (['bearer.goneTitle', 'bearer.goneText'] as const);
    return <ErrorState icon={TicketX} title={t(title)} description={t(text)} />;
  }

  const { eventTitle, validUntil, place, pickupStart, pickupEnd, sellerNumber } = pass;
  const pickup =
    pickupStart !== undefined && pickupEnd !== undefined
      ? formatDateRangeDE(pickupStart, pickupEnd)
      : (pickupStart ?? pickupEnd) !== undefined
        ? formatDateTimeDE((pickupStart ?? pickupEnd)!)
        : undefined;

  return (
    <div className="mx-auto max-w-lg space-y-5 rounded-xl border bg-card p-6 sm:p-8">
      <div className="space-y-2">
        <p className="text-sm font-medium text-primary">{t('bearer.heading')}</p>
        <h1 className="break-words text-2xl font-semibold">{eventTitle}</h1>
        <p>{t('bearer.text')}</p>
      </div>
      <QrCode
        value={pickupPassUrl(token)}
        className="mx-auto w-full max-w-64 rounded-xl border bg-white p-2"
      />
      <ul className="space-y-2 text-sm">
        {sellerNumber !== undefined && (
          <li className="flex items-start gap-2 text-base font-semibold">
            <Hash className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            {t('bearer.seller', { number: sellerNumber })}
          </li>
        )}
        {place && (
          <li className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 break-words">{place}</span>
          </li>
        )}
        <li className="flex items-start gap-2">
          <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span>{pickup ? t('bearer.pickup', { time: pickup }) : t('bearer.pickupUnknown')}</span>
        </li>
      </ul>
      <p className="text-sm text-muted-foreground">
        {t('pass.validUntil', { time: formatDateTimeDE(validUntil) })}. {t('bearer.once')}
      </p>
    </div>
  );
}
