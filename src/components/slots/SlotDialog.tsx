import { useId, useState } from 'react';
import { Pencil, Trash2, UserPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSlotChange } from '../../hooks/useSlotChange';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { formatBerlinRange } from '../../shared/berlinTime';
import {
  berlinInput,
  berlinTimestamp,
  MAX_SLOT_CAPACITY,
  type TeamSlot,
} from '../../shared/timeSlots';
import { Button } from '../ui/button';
import { ConfirmDialog } from '../ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { FieldError } from '../ui/field-error';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Notice } from '../ui/notice';
import { Skeleton } from '../ui/skeleton';
import { AttendeeRow } from './AttendeeRow';
import { SlotTimeFields } from './SlotTimeFields';

/** One slot: who booked it and, for the organizer, changing it. */
export function SlotDialog({
  eventId,
  slot,
  title,
  canManage,
  seesNames,
  now,
  onClose,
}: {
  eventId: Id<'events'>;
  slot: TeamSlot;
  title: string;
  canManage: boolean;
  /** Drop-off and pickup: only with the right to take in or return items */
  seesNames: boolean;
  now: number;
  onClose: () => void;
}) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  const id = useId();
  const attendees = useQuery(
    api.slots.bookings,
    seesNames ? { eventId, slotId: slot._id } : 'skip'
  );
  const addGuest = useMutation(api.slots.addGuest);
  const remove = useMutation(api.slots.remove);
  const { run, busy } = useSlotChange();
  const [editing, setEditing] = useState(false);
  const [guest, setGuest] = useState<string>();
  const time = formatBerlinRange(slot.start, slot.end, sharedLocale());
  const over = slot.end <= now;
  const guestName = guest?.trim() ?? '';

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{time}</DialogDescription>
        </DialogHeader>

        <section className="space-y-2">
          <h3 className="font-sans text-sm font-semibold">
            {t('bookings')} · {slot.taken}/{slot.capacity} {t('places')}
            {slot.arrived > 0 && ` · ${t('hereCount', { count: slot.arrived })}`}
          </h3>
          {!seesNames ? (
            <p className="text-sm text-muted-foreground">{t('notYours')}</p>
          ) : !attendees ? (
            <Skeleton className="h-14 w-full" />
          ) : attendees.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('nobody')}</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {attendees.map((attendee) => (
                <AttendeeRow
                  key={attendee._id}
                  eventId={eventId}
                  attendee={attendee}
                  removable={canManage}
                  run={run}
                  busy={busy}
                />
              ))}
            </ul>
          )}
        </section>

        {canManage && !over && guest !== undefined && (
          <form
            className="space-y-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!guestName) return;
              const saved = await run(
                () => addGuest({ eventId, slotId: slot._id, name: guestName }),
                t('guestAdded', { name: guestName })
              );
              if (saved) setGuest(undefined);
            }}
          >
            <Label htmlFor={`${id}-guest`}>{t('guestName')}</Label>
            <div className="flex gap-2">
              <Input
                id={`${id}-guest`}
                autoFocus
                required
                maxLength={100}
                aria-describedby={`${id}-guest-hint`}
                value={guest}
                onChange={(e) => setGuest(e.target.value)}
              />
              <Button type="submit" loading={busy} disabled={busy || !guestName}>
                {t('guestAdd')}
              </Button>
            </div>
            <p id={`${id}-guest-hint`} className="text-xs text-muted-foreground">
              {t('guestHint')}
            </p>
          </form>
        )}

        {canManage && editing && (
          <SlotEditor eventId={eventId} slot={slot} onDone={() => setEditing(false)} />
        )}

        {canManage && (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            {!over && guest === undefined && slot.taken < slot.capacity && (
              <Button variant="outline" size="sm" onClick={() => setGuest('')}>
                <UserPlus /> {t('guest')}
              </Button>
            )}
            {!editing && (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <Pencil /> {t('edit')}
              </Button>
            )}
            <ConfirmDialog
              trigger={
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 /> {t('delete')}
                </Button>
              }
              title={t('deleteTitle')}
              description={
                <>
                  {t('deleteText', { time })}
                  {slot.bookings > 0 && !over && <> {t('deleteTell', { count: slot.bookings })}</>}
                </>
              }
              confirmLabel={t('delete')}
              destructive
              onConfirm={() =>
                void run(() => remove({ eventId, slotId: slot._id }), t('deleted')).then(
                  (done) => done && onClose()
                )
              }
            >
              <Unreachable slot={slot} />
            </ConfirmDialog>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Whom no mail reaches when the slot changes. */
function Unreachable({ slot }: { slot: TeamSlot }) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  if (!slot.unreachable) return null;
  return <Notice variant="warning">{t('tellYourself', { count: slot.unreachable })}</Notice>;
}

function SlotEditor({
  eventId,
  slot,
  onDone,
}: {
  eventId: Id<'events'>;
  slot: TeamSlot;
  onDone: () => void;
}) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  const id = useId();
  const edit = useMutation(api.slots.edit);
  const { run, busy } = useSlotChange();
  const [window, setWindow] = useState(() => {
    const from = berlinInput(slot.start);
    return { day: from.day, from: from.time, to: berlinInput(slot.end).time };
  });
  const [places, setPlaces] = useState(String(slot.capacity));
  const start = berlinTimestamp(window.day, window.from);
  const end = berlinTimestamp(window.day, window.to);
  const valid = end > start;
  const moved = start !== slot.start || end !== slot.end;

  return (
    <form
      className="space-y-4 rounded-lg border p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid) return;
        const saved = await run(
          () => edit({ eventId, slotId: slot._id, start, end, capacity: Number(places) }),
          t('saved')
        );
        if (saved) onDone();
      }}
    >
      <SlotTimeFields value={window} onChange={setWindow} />
      {!valid && <FieldError>{t('invalidTime')}</FieldError>}
      <div className="space-y-2">
        <Label htmlFor={`${id}-places`}>{t('capacityOne')}</Label>
        <Input
          id={`${id}-places`}
          type="number"
          inputMode="numeric"
          required
          min={Math.max(1, slot.taken)}
          max={MAX_SLOT_CAPACITY}
          value={places}
          onChange={(e) => setPlaces(e.target.value)}
        />
      </div>
      {moved && valid && slot.bookings > 0 && (
        <>
          <Notice>{t('willTell', { count: slot.bookings })}</Notice>
          <Unreachable slot={slot} />
        </>
      )}
      <Button type="submit" className="w-full sm:w-auto" loading={busy} disabled={busy || !valid}>
        {t('save')}
      </Button>
    </form>
  );
}
