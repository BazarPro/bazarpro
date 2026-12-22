import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { joinLocal, localTime, splitLocal, toLocalValue } from '../../lib/eventDates';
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
import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
import { TimeInput } from '../ui/time-input';

export interface ScheduleOption {
  title: string;
  hint: string;
  /** The button while it is chosen */
  submit: string;
}

/** Now or at a time: when the invitations go out, and when the registration opens for all. */
export function ScheduleDialog({
  open,
  onOpenChange,
  title,
  text,
  now,
  later,
  value,
  suggestion,
  max,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  text: string;
  now: ScheduleOption;
  later: ScheduleOption;
  /** The time planned so far */
  value?: number;
  /** Filled in without one */
  suggestion: number;
  /** The time has to be before, e.g. the end of the bazaar */
  max: number;
  /** null: now */
  onSave: (time: number | null) => Promise<boolean>;
}) {
  const { t } = useTranslation(['organizer', 'common']);
  const [when, setWhen] = useState<'now' | 'later'>('later');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initial = splitLocal(toLocalValue(value ?? suggestion));
    setDay(initial.date);
    setTime(initial.time);
    setWhen('later');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens, not while typing
  }, [open]);

  const chosen = localTime(joinLocal(day, time));
  const error =
    when === 'now' || Number.isNaN(chosen)
      ? undefined
      : chosen <= Date.now()
        ? t('regulars.schedule.past')
        : chosen >= max
          ? t('regulars.schedule.tooLate')
          : undefined;
  const ready = when === 'now' || (!Number.isNaN(chosen) && !error);
  const options = { now, later };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setSaving(true);
    const saved = await onSave(when === 'now' ? null : chosen);
    setSaving(false);
    if (saved) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <RadioGroup value={when} onValueChange={(next) => setWhen(next as 'now' | 'later')}>
            {(['later', 'now'] as const).map((option) => (
              <div key={option} className="rounded-lg border">
                <Label
                  htmlFor={`schedule-${option}`}
                  className="flex cursor-pointer items-start gap-3 p-3 font-normal"
                >
                  <RadioGroupItem id={`schedule-${option}`} value={option} className="mt-0.5" />
                  <span>
                    <span className="block font-medium">{options[option].title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {options[option].hint}
                    </span>
                  </span>
                </Label>
                {option === 'later' && when === 'later' && (
                  <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-3 px-3 pb-3 sm:pl-10">
                    <div className="space-y-1.5">
                      <Label htmlFor="schedule-day">{t('basic.day')}</Label>
                      <Input
                        id="schedule-day"
                        type="date"
                        value={day}
                        onChange={(event) => setDay(event.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="schedule-time">{t('regulars.schedule.time')}</Label>
                      <TimeInput id="schedule-time" value={time} onChange={setTime} />
                    </div>
                    {error && (
                      <p role="alert" className="col-span-2 text-xs text-destructive">
                        {error}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </RadioGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" loading={saving} disabled={!ready || saving}>
              {options[when].submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
