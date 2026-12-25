import { useTranslation } from 'react-i18next';
import { sharedLocale } from '../../i18n/format';
import { cn } from '../../lib/utils';
import { shortSlotTime, slotsByDay, type OpenSlot } from '../../shared/timeSlots';

/** The slots to choose from, by day: the time and how many places are left. */
export function SlotGrid({
  slots,
  chosenId,
  places = 1,
  busy = false,
  ownLabel,
  onPick,
}: {
  slots: OpenSlot[];
  chosenId?: string;
  /** Slots with fewer places left cannot be chosen */
  places?: number;
  busy?: boolean;
  /** Stands at the chosen one instead of its free places, e.g. "deins" */
  ownLabel?: string;
  onPick: (slot: OpenSlot) => void;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'slots' });
  return (
    <div className="space-y-4">
      {slotsByDay(slots, sharedLocale()).map(({ day, items }) => (
        <div key={day} role="group" aria-label={day}>
          <p className="mb-2 text-sm font-medium">{day}</p>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
            {items.map((slot) => {
              const chosen = slot._id === chosenId;
              return (
                <li key={slot._id}>
                  <button
                    type="button"
                    aria-pressed={chosen}
                    disabled={busy || (!chosen && slot.free < places)}
                    onClick={() => onPick(slot)}
                    className={cn(
                      'flex min-h-14 w-full cursor-pointer flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-sm outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring disabled:cursor-not-allowed',
                      chosen
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'bg-card hover:border-primary hover:bg-primary/5 disabled:border-dashed disabled:bg-transparent disabled:text-muted-foreground'
                    )}
                  >
                    <span className="font-medium tabular-nums">{shortSlotTime(slot)}</span>
                    <span className={cn('text-xs', !chosen && 'text-muted-foreground')}>
                      {chosen && ownLabel
                        ? ownLabel
                        : slot.free > 0
                          ? t('free', { count: slot.free })
                          : t('full')}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
