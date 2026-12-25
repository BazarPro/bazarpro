import { Check, Trash2, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { RunSlotChange } from '../../hooks/useSlotChange';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { formatSlotTime, type Attendee } from '../../shared/timeSlots';
import { SellerNumberBadge } from '../sellers/SellerNumberBadge';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { ConfirmDialog } from '../ui/confirm-dialog';

/** One booking for the team: who, with how many, and ticking off that they are here. */
export function AttendeeRow({
  eventId,
  attendee,
  detail,
  removable = false,
  run,
  busy,
}: {
  eventId: Id<'events'>;
  attendee: Attendee;
  /** Which slot it is, where the list does not say so */
  detail?: string;
  removable?: boolean;
  run: RunSlotChange;
  busy: boolean;
}) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  const setArrived = useMutation(api.slots.setArrived);
  const remove = useMutation(api.slots.removeBooking);
  const { _id: bookingId, name, arrivedAt, confirmBy } = attendee;
  const mark = (arrived: boolean) =>
    void run(
      () => setArrived({ eventId, bookingId, arrived }),
      arrived ? t('checkedIn', { name }) : t('undone')
    );

  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
      <div className="min-w-0 flex-1 basis-40">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="break-words font-medium">{name}</span>
          <SellerNumberBadge number={attendee.sellerNumber} />
          {attendee.places > 1 && (
            <Badge variant="secondary">{t('persons', { count: attendee.places })}</Badge>
          )}
        </div>
        {confirmBy !== undefined && (
          <div className="text-xs text-muted-foreground">
            {t('heldUntil', { time: formatSlotTime(confirmBy, undefined, sharedLocale()) })}
          </div>
        )}
        {detail && <div className="text-xs tabular-nums text-muted-foreground">{detail}</div>}
      </div>
      <div className="flex items-center gap-1">
        {confirmBy !== undefined ? (
          <Badge variant="warning">{t('unconfirmed')}</Badge>
        ) : arrivedAt ? (
          <>
            <Badge variant="success">
              <Check />
              {t('since', { time: formatSlotTime(arrivedAt, undefined, sharedLocale()) })}
            </Badge>
            <Button
              size="icon"
              variant="ghost"
              className="size-9"
              disabled={busy}
              aria-label={t('undoFor', { name })}
              title={t('undo')}
              onClick={() => mark(false)}
            >
              <Undo2 />
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="soft"
            disabled={busy}
            aria-label={t('hereFor', { name })}
            onClick={() => mark(true)}
          >
            <Check /> {t('here')}
          </Button>
        )}
        {removable && (
          <ConfirmDialog
            trigger={
              <Button
                size="icon"
                variant="ghost"
                className="size-9 text-muted-foreground hover:text-destructive"
                disabled={busy}
                aria-label={t('removeFor', { name })}
                title={t('removeConfirm')}
              >
                <Trash2 />
              </Button>
            }
            title={t('removeTitle')}
            description={t(confirmBy === undefined ? 'removeText' : 'removeHeldText', { name })}
            confirmLabel={t('removeConfirm')}
            destructive
            onConfirm={() => void run(() => remove({ eventId, bookingId }), t('removed'))}
          />
        )}
      </div>
    </li>
  );
}
