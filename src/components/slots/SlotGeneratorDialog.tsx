import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSlotChange } from '../../hooks/useSlotChange';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { berlinDayAt } from '../../shared/berlinTime';
import {
  berlinInput,
  berlinTimestamp,
  generateSlots,
  MAX_SLOT_CAPACITY,
  slotsOverlap,
  suggestWindow,
  type ScheduledEvent,
  type SlotPurpose,
  type TeamSlot,
} from '../../shared/timeSlots';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { NativeSelect } from '../ui/native-select';
import { SlotTimeFields } from './SlotTimeFields';

const LENGTHS = [10, 15, 20, 30, 45, 60, 90, 120];
/** In the list of lengths: the whole window is one slot */
const WHOLE = 0;

/** New slots in one go: from 14:00 until 18:00 every 30 minutes, 10 places each. */
export function SlotGeneratorDialog({
  event,
  purpose,
  title,
  existing,
  onClose,
}: {
  event: ScheduledEvent & { _id: Id<'events'> };
  purpose: SlotPurpose;
  title: string;
  /** The slots for this purpose so far */
  existing: TeamSlot[];
  onClose: () => void;
}) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  const id = useId();
  const add = useMutation(api.slots.add);
  const { run, busy } = useSlotChange();
  const [window, setWindow] = useState(() => {
    const suggested = suggestWindow(event, purpose);
    const last = existing.at(-1);
    // Whoever adds more most likely needs the next day
    return last
      ? { ...suggested, day: berlinInput(berlinDayAt(last.start, 1, 12 * 60)).day }
      : suggested;
  });
  const [every, setEvery] = useState(30);
  const [places, setPlaces] = useState('10');

  const { day, from, to } = window;
  const minutes = Math.round((berlinTimestamp(day, to) - berlinTimestamp(day, from)) / 60_000);
  const slots = generateSlots(day, from, to, every === WHOLE ? minutes : every);
  const capacity = Number(places);
  const overlap = slots.some((slot) => existing.some((other) => slotsOverlap(slot, other)));
  const ready = slots.length > 0 && !overlap && capacity > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t(`about.${purpose}`)}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!ready) return;
            const saved = await run(
              () => add({ eventId: event._id, purpose, slots, capacity }),
              t('created')
            );
            if (saved) onClose();
          }}
        >
          <SlotTimeFields value={window} onChange={setWindow} />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor={`${id}-every`}>{t('every')}</Label>
              <NativeSelect
                id={`${id}-every`}
                value={every}
                onChange={(e) => setEvery(Number(e.target.value))}
              >
                {LENGTHS.map((length) => (
                  <option key={length} value={length}>
                    {t('minutes', { count: length })}
                  </option>
                ))}
                <option value={WHOLE}>{t('whole')}</option>
              </NativeSelect>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-places`}>{t('capacity')}</Label>
              <Input
                id={`${id}-places`}
                type="number"
                inputMode="numeric"
                required
                min={1}
                max={MAX_SLOT_CAPACITY}
                value={places}
                onChange={(e) => setPlaces(e.target.value)}
              />
            </div>
          </div>
          <p
            role="status"
            className={
              ready
                ? 'rounded-md bg-muted px-3 py-2 text-sm font-medium'
                : 'text-sm text-destructive empty:hidden'
            }
          >
            {slots.length === 0
              ? t('previewNone')
              : overlap
                ? t('overlap')
                : capacity > 0 &&
                  t('preview', { count: slots.length, places: slots.length * capacity })}
          </p>
          <DialogFooter>
            <Button type="submit" loading={busy} disabled={busy || !ready}>
              {t('createCount', { count: slots.length })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
