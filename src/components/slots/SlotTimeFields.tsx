import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { TimeInput } from '../ui/time-input';

export interface SlotWindow {
  day: string;
  from: string;
  to: string;
}

/** Day, from and until, as the window of new slots and the time of one. */
export function SlotTimeFields({
  value,
  onChange,
}: {
  value: SlotWindow;
  onChange: (value: SlotWindow) => void;
}) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  const id = useId();
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <div className="col-span-2 space-y-2 sm:col-span-1">
        <Label htmlFor={`${id}-day`}>{t('day')}</Label>
        <Input
          id={`${id}-day`}
          type="date"
          required
          value={value.day}
          onChange={(e) => onChange({ ...value, day: e.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-from`}>{t('from')}</Label>
        <TimeInput
          id={`${id}-from`}
          required
          value={value.from}
          onChange={(from) => onChange({ ...value, from })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-to`}>{t('to')}</Label>
        <TimeInput
          id={`${id}-to`}
          required
          value={value.to}
          onChange={(to) => onChange({ ...value, to })}
        />
      </div>
    </div>
  );
}
