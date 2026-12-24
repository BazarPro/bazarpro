import { describe, expect, it } from 'vitest';
import { formatBerlinRange } from './berlinTime';
import { openingHours } from './volunteers';

const hours = (start: string, end: string) =>
  openingHours(Date.parse(start), Date.parse(end)).map(({ starts, ends }) =>
    formatBerlinRange(starts, ends).replace(/ 20\d\d/, '')
  );

describe('openingHours', () => {
  it('gives every day its hours, without the nights', () => {
    expect(hours('2027-01-09T10:00+01:00', '2027-01-10T16:00+01:00')).toEqual([
      'Samstag, 9. Januar, 10:00–16:00 Uhr',
      'Sonntag, 10. Januar, 10:00–16:00 Uhr',
    ]);
  });

  it('keeps the clock when summer time starts or ends', () => {
    expect(hours('2027-03-27T10:00+01:00', '2027-03-28T16:00+02:00')).toEqual([
      'Samstag, 27. März, 10:00–16:00 Uhr',
      'Sonntag, 28. März, 10:00–16:00 Uhr',
    ]);
    expect(hours('2026-10-24T10:00+02:00', '2026-10-26T16:00+01:00')).toHaveLength(3);
    expect(hours('2026-10-24T10:00+02:00', '2026-10-26T16:00+01:00')[1]).toBe(
      'Sonntag, 25. Oktober, 10:00–16:00 Uhr'
    );
  });

  it('closes in the evening when the last day ends before the first one starts', () => {
    expect(hours('2027-01-08T14:00+01:00', '2027-01-10T12:00+01:00')).toEqual([
      'Freitag, 8. Januar, 14:00–18:00 Uhr',
      'Samstag, 9. Januar, 9:00–18:00 Uhr',
      'Sonntag, 10. Januar, 9:00–12:00 Uhr',
    ]);
  });

  it('leaves a single day and a night alone', () => {
    expect(hours('2027-01-09T10:00+01:00', '2027-01-09T16:00+01:00')).toHaveLength(1);
    expect(hours('2027-01-09T20:00+01:00', '2027-01-10T01:00+01:00')).toHaveLength(1);
  });
});
