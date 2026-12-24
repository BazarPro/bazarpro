import type { TFunction } from 'i18next';
import { joinLocal, localTime, splitLocal, toLocalValue } from './eventDates';

export type When = 'now' | 'later';

/** Now or at a time, as the inputs hold it */
export interface ScheduleValue {
  when: When;
  day: string;
  time: string;
}

/** `time` filled in, whichever of the two is chosen */
export function scheduleAt(time: number, when: When = 'later'): ScheduleValue {
  const { date, time: clock } = splitLocal(toLocalValue(time));
  return { when, day: date, time: clock };
}

/** null: now; NaN: not complete yet */
export function scheduledTime(value: ScheduleValue): number | null {
  return value.when === 'now' ? null : localTime(joinLocal(value.day, value.time));
}

/** What is wrong with a complete time; `max` is the first moment too late. */
export function scheduleError(
  value: ScheduleValue,
  max: number,
  t: TFunction<'organizer'>
): string | undefined {
  const time = scheduledTime(value);
  if (time === null || Number.isNaN(time)) return undefined;
  if (time <= Date.now()) return t('regulars.schedule.past');
  // NaN while the bazaar has no date yet: then nothing is too late
  if (time >= max) return t('regulars.schedule.tooLate');
  return undefined;
}
