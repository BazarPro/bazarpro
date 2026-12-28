import { describe, expect, it } from 'vitest';
import '../i18n';
import { startsIn, whenLabel } from './eventWhen';

const HOUR = 60 * 60 * 1000;
const now = new Date(2026, 10, 29, 10, 0).getTime();
const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 0).getTime();

describe('whenLabel', () => {
  it('says until when a bazaar runs today, or only that it runs', () => {
    const today = { startDate: at(29, 8), endDate: at(29, 14) };
    expect(whenLabel(today, now, true)).toMatch(/14:00/);
    expect(whenLabel(today, now, true, { short: true })).not.toMatch(/14:00/);
    const days = { startDate: at(28, 8), endDate: at(30, 18) };
    expect(whenLabel(days, now, true)).toBe(whenLabel(days, now, true, { short: true }));
  });

  it('names today, tomorrow and the days ahead, as far as asked', () => {
    expect(whenLabel({ startDate: now + 3 * HOUR, endDate: now + 6 * HOUR }, now, false)).toMatch(
      /13:00/
    );
    const tomorrow = { startDate: at(30, 9), endDate: at(30, 14) };
    expect(whenLabel(tomorrow, now, false, { withinDays: 1 })).toMatch(/09:00/);
    const later = { startDate: at(29 + 3, 9), endDate: at(29 + 3, 14) };
    expect(whenLabel(later, now, false)).toMatch(/3/);
    expect(whenLabel(later, now, false, { withinDays: 1 })).toBeUndefined();
    expect(whenLabel({ startDate: at(20, 9), endDate: at(20, 14) }, now, false)).toBeUndefined();
  });
});

describe('startsIn', () => {
  it('counts days, then weeks, then months', () => {
    expect(startsIn(at(29, 18), now)).toBe('heute');
    expect(startsIn(at(29 + 12, 8), now)).toBe('in 12 Tagen');
    expect(startsIn(at(29 + 35, 8), now)).toBe('in 5 Wochen');
    expect(startsIn(at(29 + 92, 8), now)).toBe('in 3 Monaten');
  });
});
