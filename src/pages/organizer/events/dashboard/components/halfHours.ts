import { berlinStartOfDay } from '../../../../../shared/berlinTime';

export type HalfHour = { at: number; revenue: number; items: number };
const STEP = 30 * 60 * 1000;

/** The half hours of each day with sales, those without any in between filled in */
export function daysOf(timeline: HalfHour[]): { day: number; slots: HalfHour[] }[] {
  const days = new Map<number, HalfHour[]>();
  for (const slot of [...timeline].sort((a, b) => a.at - b.at)) {
    const day = berlinStartOfDay(slot.at);
    const slots = days.get(day) ?? [];
    const last = slots.at(-1);
    for (let at = last ? last.at + STEP : slot.at; at < slot.at; at += STEP) {
      slots.push({ at, revenue: 0, items: 0 });
    }
    slots.push(slot);
    days.set(day, slots);
  }
  return [...days].map(([day, slots]) => ({ day, slots }));
}

/** The end of the axis: the next round number above the tallest bar */
export function niceTop(value: number): number {
  if (value <= 0) return 10;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 4, 5, 10].map((step) => step * power).find((step) => step >= value) ?? value;
}
