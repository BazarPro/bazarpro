import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { scheduleAt, scheduledTime, scheduleError } from '../../lib/schedule';
import { ScheduleFields, type ScheduleText } from './ScheduleFields';

export interface ScheduleOption extends ScheduleText {
  /** The button while it is chosen */
  submit: string;
}

/**
 * Now or at a time: when the bazaar is published, the invitations go out, and the
 * registration opens for all.
 */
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
  const [schedule, setSchedule] = useState(() => scheduleAt(value ?? suggestion));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setSchedule(scheduleAt(value ?? suggestion));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens, not while typing
  }, [open]);

  const chosen = scheduledTime(schedule);
  const ready = !Number.isNaN(chosen) && !scheduleError(schedule, max, t);
  const options = { now, later };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setSaving(true);
    const saved = await onSave(chosen);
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
          <ScheduleFields value={schedule} onChange={setSchedule} options={options} max={max} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" loading={saving} disabled={!ready || saving}>
              {options[schedule.when].submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
