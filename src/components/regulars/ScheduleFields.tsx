import { useTranslation } from 'react-i18next';
import { dateLocale } from '../../i18n/format';
import { scheduledTime, scheduleError, type ScheduleValue, type When } from '../../lib/schedule';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
import { TimeInput } from '../ui/time-input';

export interface ScheduleText {
  title: string;
  hint: string;
}

/** "MEZ (Europe/Berlin)": the zone the inputs mean, at that time of the year */
function timeZone(time: number): string {
  const format = new Intl.DateTimeFormat(dateLocale(), { timeZoneName: 'short' });
  const short = format.formatToParts(time).find((part) => part.type === 'timeZoneName')?.value;
  const zone = format.resolvedOptions().timeZone;
  return short ? `${short} (${zone})` : zone;
}

/** The two choices, with day and time below the later one. */
export function ScheduleFields({
  value,
  onChange,
  options,
  order = ['later', 'now'],
  max,
}: {
  value: ScheduleValue;
  onChange: (value: ScheduleValue) => void;
  options: Record<When, ScheduleText>;
  order?: readonly When[];
  max: number;
}) {
  const { t } = useTranslation('organizer');
  const error = scheduleError(value, max, t);
  const chosen = scheduledTime(value);
  return (
    <RadioGroup
      value={value.when}
      onValueChange={(when) => onChange({ ...value, when: when as When })}
    >
      {order.map((option) => (
        <div key={option} className="rounded-lg border">
          <Label
            htmlFor={`schedule-${option}`}
            className="flex cursor-pointer items-start gap-3 p-3 font-normal"
          >
            <RadioGroupItem id={`schedule-${option}`} value={option} className="mt-0.5" />
            <span>
              <span className="block font-medium">{options[option].title}</span>
              <span className="block text-xs text-muted-foreground">{options[option].hint}</span>
            </span>
          </Label>
          {option === 'later' && value.when === 'later' && (
            <div className="grid max-w-md grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-3 px-3 pb-3 sm:pl-10">
              <div className="space-y-1.5">
                <Label htmlFor="schedule-day">{t('basic.day')}</Label>
                <Input
                  id="schedule-day"
                  type="date"
                  value={value.day}
                  onChange={(event) => onChange({ ...value, day: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="schedule-time">{t('regulars.schedule.time')}</Label>
                <TimeInput
                  id="schedule-time"
                  value={value.time}
                  onChange={(time) => onChange({ ...value, time })}
                />
              </div>
              {error ? (
                <p role="alert" className="col-span-2 text-xs text-destructive">
                  {error}
                </p>
              ) : (
                <p className="col-span-2 text-xs text-muted-foreground">
                  {t('regulars.schedule.zone', { zone: timeZone(chosen || Date.now()) })}
                </p>
              )}
            </div>
          )}
        </div>
      ))}
    </RadioGroup>
  );
}
