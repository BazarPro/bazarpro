import { useState, type ReactNode } from 'react';
import { CalendarPlus, CalendarX, Clock, MapPin, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Seo } from '../../../components/seo/Seo';
import { Button } from '../../../components/ui/button';
import { ConfirmDialog } from '../../../components/ui/confirm-dialog';
import { ErrorState } from '../../../components/ui/error-state';
import { PageSkeleton } from '../../../components/ui/loading';
import { Notice } from '../../../components/ui/notice';
import { QrCode } from '../../../components/ui/QrCode';
import { useNowPassing } from '../../../hooks/useNowPassing';
import { useLinkToken } from '../../../hooks/useLinkToken';
import { usePublicQuery } from '../../../hooks/usePublicQuery';
import { useChange } from '../../../hooks/useChange';
import { sharedLocale } from '../../../i18n/format';
import { api } from '../../../lib/api/functions';
import { useMutation } from '../../../lib/api/react';
import { downloadIcsEvent } from '../../../lib/calendar';
import { formatBerlinRange, formatBerlinTime } from '../../../shared/berlinTime';
import { slotQrValue } from '../../../shared/timeSlots';

/**
 * Behind the link in the mail to a visitor: confirming, then the code for the entrance and
 * cancelling. Only the buttons confirm and cancel: mail programs open links ahead.
 */
export function SlotBookingPage() {
  const { t } = useTranslation('events', { keyPrefix: 'slots' });
  const token = useLinkToken();
  const reservation = usePublicQuery(api.slots.byToken, { token });
  const now = useNowPassing([reservation?.end, reservation?.confirmBy]);
  const confirm = useMutation(api.slots.confirm);
  const cancel = useMutation(api.slots.cancelByToken);
  const { run, busy } = useChange();
  /** The bazaar of the reservation cancelled here */
  const [cancelledFor, setCancelledFor] = useState<string>();
  const seo = <Seo title={t('reservation.title')} noIndex />;

  if (cancelledFor) {
    return (
      <>
        {seo}
        <ErrorState
          icon={CalendarX}
          title={t('reservation.cancelledTitle')}
          description={t('reservation.cancelledText')}
        >
          <Button asChild>
            <Link to={`/public-events/${cancelledFor}/entry`}>{t('reservation.again')}</Link>
          </Button>
        </ErrorState>
      </>
    );
  }
  if (reservation === undefined) return <PageSkeleton />;
  if (!reservation || (reservation.confirmBy && reservation.confirmBy <= now)) {
    return (
      <>
        {seo}
        <ErrorState
          icon={CalendarX}
          title={t('reservation.goneTitle')}
          description={t('reservation.goneText')}
        />
      </>
    );
  }

  const { event, start, end, name, places, code, confirmBy, arrived } = reservation;
  const time = formatBerlinRange(start, end, sharedLocale());
  const over = end <= now;
  const cancelButton = (label: ReactNode) => (
    <ConfirmDialog
      trigger={
        <Button variant="outline" disabled={busy}>
          <CalendarX /> {label}
        </Button>
      }
      title={t('reservation.cancelTitle')}
      description={t('cancelText', { time })}
      confirmLabel={t('reservation.cancel')}
      destructive
      onConfirm={() =>
        void run(() => cancel({ token })).then((done) => done && setCancelledFor(event._id))
      }
    />
  );

  return (
    <div className="mx-auto max-w-lg space-y-6 rounded-xl border bg-card p-5 sm:p-8">
      {seo}
      <div className="space-y-1">
        <p className="text-sm font-medium text-primary">{t('reservation.title')}</p>
        <h1 className="break-words text-2xl font-semibold">{event.title}</h1>
      </div>
      <ul className="space-y-2 text-sm">
        <li className="flex items-start gap-2 text-base font-medium">
          <Clock className="mt-1 size-4 shrink-0 text-muted-foreground" />
          <span>
            {t('purpose.entry')}: {time}
          </span>
        </li>
        {event.place && (
          <li className="flex items-start gap-2">
            <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 break-words">{event.place}</span>
          </li>
        )}
        <li className="flex items-start gap-2">
          <Users className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 break-words">
            {t('reservation.forName', { name })} · {t('reservation.persons', { count: places })}
          </span>
        </li>
      </ul>

      {arrived ? (
        <Notice variant="success">{t('reservation.arrived')}</Notice>
      ) : over ? (
        <Notice>{t('reservation.over')}</Notice>
      ) : confirmBy || !code ? (
        <div className="grid gap-2">
          <Notice className="mb-2" title={t('reservation.confirmTitle')}>
            {t('reservation.confirmText', { time: formatBerlinTime(confirmBy ?? end) })}
          </Notice>
          <Button
            size="lg"
            loading={busy}
            disabled={busy}
            onClick={() => void run(() => confirm({ token }))}
          >
            {t('reservation.confirm')}
          </Button>
          {cancelButton(t('reservation.cancel'))}
        </div>
      ) : (
        <>
          <div className="flex flex-col items-center gap-3 rounded-lg border p-5 text-center">
            <QrCode value={slotQrValue(code)} className="w-44 rounded-md" />
            <p className="text-sm text-muted-foreground">{t('reservation.code')}</p>
            <p className="-mt-2 font-mono text-2xl font-semibold tracking-widest">{code}</p>
            <p className="text-sm">{t('reservation.codeHint')}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button
              variant="outline"
              onClick={() =>
                downloadIcsEvent({
                  title: t('calendarTitle', { purpose: t('purpose.entry'), event: event.title }),
                  description: `${t('reservation.code')}: ${code}`,
                  location: event.place,
                  startDate: start,
                  endDate: end,
                })
              }
            >
              <CalendarPlus /> {t('calendar')}
            </Button>
            {cancelButton(t('reservation.cancel'))}
          </div>
        </>
      )}
    </div>
  );
}
