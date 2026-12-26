import { describe, expect, it } from 'vitest';
import {
  berlinInput,
  berlinTimestamp,
  formatSlotTime,
  generateSlots,
  schedule,
  slotCodeOf,
  slotLabel,
  slotQrValue,
  slotsByDay,
  slotsOverlap,
  suggestWindow,
} from './timeSlots';

const at = (iso: string) => Date.parse(iso);
const START = at('2099-10-10T10:00+02:00');
const event = { startDate: START, endDate: at('2099-10-10T14:00+02:00') };

describe('generateSlots', () => {
  it('fills the window back to back', () => {
    const slots = generateSlots('2099-10-10', '14:00', '18:00', 30);
    expect(slots).toHaveLength(8);
    expect(slots[0]).toEqual({
      start: at('2099-10-10T14:00+02:00'),
      end: at('2099-10-10T14:30+02:00'),
    });
    expect(slots.at(-1)?.end).toBe(at('2099-10-10T18:00+02:00'));
  });

  it('leaves out a rest that is too short', () => {
    expect(generateSlots('2099-10-10', '14:00', '15:10', 30)).toHaveLength(2);
  });

  it('makes nothing of an incomplete or turned window', () => {
    expect(generateSlots('', '14:00', '18:00', 30)).toEqual([]);
    expect(generateSlots('2099-10-10', '', '18:00', 30)).toEqual([]);
    expect(generateSlots('2099-10-10', '18:00', '14:00', 30)).toEqual([]);
    expect(generateSlots('2099-10-10', '14:00', '18:00', NaN)).toEqual([]);
  });

  it('skips the hour that is missing when summer time starts', () => {
    // 29 March 2099: 2:00 is 3:00 at once
    const slots = generateSlots('2099-03-29', '01:00', '04:00', 60);
    expect(slots.every(({ start, end }) => end - start === 3_600_000)).toBe(true);
  });
});

describe('times in Berlin', () => {
  it('reads and writes the clock in summer and winter', () => {
    expect(berlinInput(START)).toEqual({ day: '2099-10-10', time: '10:00' });
    expect(berlinTimestamp('2099-12-05', '09:15')).toBe(at('2099-12-05T09:15+01:00'));
    expect(berlinTimestamp('2099-12-05', '')).toBeNaN();
  });

  it('names the date of the end only when it differs', () => {
    expect(formatSlotTime(START, event.endDate, 'de')).toBe('10:00–14:00 Uhr');
    expect(formatSlotTime(START, undefined, 'en')).toBe('10:00');
    expect(formatSlotTime(START, START + 86_400_000, 'de')).toBe(
      '10:00 Uhr bis Sonntag, 11. Oktober 2099, 10:00 Uhr'
    );
  });
});

describe('suggestWindow', () => {
  it('takes the times of the bazaar', () => {
    const sellerLogistics = {
      dropoffStart: at('2099-10-09T16:00+02:00'),
      dropoffEnd: at('2099-10-09T18:30+02:00'),
    };
    const planned = { ...event, sellerLogistics };
    expect(suggestWindow(planned, 'dropoff')).toEqual({
      day: '2099-10-09',
      from: '16:00',
      to: '18:30',
    });
    expect(suggestWindow(planned, 'entry')).toEqual({
      day: '2099-10-10',
      from: '10:00',
      to: '14:00',
    });
    expect(suggestWindow(planned, 'pickup')).toEqual({
      day: '2099-10-10',
      from: '14:00',
      to: '15:00',
    });
  });

  it('goes on with the next date without slots, then with the day after', () => {
    const second = { start: at('2099-10-10T08:00+02:00'), end: at('2099-10-10T09:00+02:00') };
    const planned = {
      ...event,
      sellerLogistics: {
        dropoffStart: at('2099-10-09T16:00+02:00'),
        dropoffEnd: at('2099-10-09T18:00+02:00'),
      },
      features: { extraDates: [{ kind: 'dropoff' as const, label: '', ...second }] },
    };
    const first = { start: at('2099-10-09T16:00+02:00'), end: at('2099-10-09T18:00+02:00') };
    expect(suggestWindow(planned, 'dropoff', [first])).toEqual({
      day: '2099-10-10',
      from: '08:00',
      to: '09:00',
    });
    expect(suggestWindow(planned, 'dropoff', [first, second]).day).toBe('2099-10-11');
  });

  it('stays on the first day of a longer bazaar', () => {
    expect(suggestWindow({ ...event, endDate: START + 3 * 86_400_000 }, 'entry').to).toBe('18:00');
  });
});

describe('schedule', () => {
  it('lists all dates in order, also at the same time', () => {
    const rows = schedule({
      ...event,
      sellerLogistics: { dropoffStart: START - 7_200_000, pickupStart: event.endDate },
      features: {
        extraDates: [
          { label: 'Kuchenannahme', start: START - 7_200_000, end: START - 3_600_000 },
          {
            kind: 'dropoff',
            label: 'Zweiter Abgabetag',
            start: START - 86_400_000,
            end: START - 80_000_000,
          },
          { kind: 'pickup', label: '', start: START + 86_400_000, end: START + 90_000_000 },
        ],
      },
    });
    expect(rows.map((row) => row.label ?? row.kind)).toEqual([
      'Zweiter Abgabetag',
      'dropoff',
      'Kuchenannahme',
      'bazaar',
      'pickup',
      'pickup',
    ]);
    expect(slotsByDay(rows, 'de').map(({ day, items }) => [day, items.length])).toEqual([
      ['Freitag, 9. Oktober 2099', 1],
      ['Samstag, 10. Oktober 2099', 4],
      ['Sonntag, 11. Oktober 2099', 1],
    ]);
  });

  it('calls drop-off and pickup set-up and tear-down with direct sale', () => {
    const rows = schedule({
      ...event,
      features: { directSale: true },
      sellerLogistics: { dropoffStart: START, pickupStart: event.endDate },
    });
    expect(rows.map((row) => row.kind).sort()).toEqual(['bazaar', 'setup', 'teardown']);
    expect(slotLabel('entry', true)).toBe('entry');
  });
});

it('knows the code in its QR code and a code as typed', () => {
  expect(slotCodeOf(slotQrValue('AB23CD'))).toBe('AB23CD');
  expect(slotCodeOf('AB23CD')).toBeNull();
});

it('lets slots touch but not overlap', () => {
  const slot = { start: 0, end: 10 };
  expect(slotsOverlap(slot, { start: 10, end: 20 })).toBe(false);
  expect(slotsOverlap(slot, { start: 9, end: 20 })).toBe(true);
});
