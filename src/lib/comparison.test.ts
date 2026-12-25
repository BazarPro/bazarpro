import { describe, expect, it } from 'vitest';
import type { ComparedEvent, SalesTotals } from './api/types';
import { comparisonNotes, minutesSince, percentChange } from './comparison';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const sales = (more: Partial<SalesTotals> = {}): SalesTotals => ({
  revenue: 100,
  items: 20,
  purchases: 8,
  unassignedItems: 0,
  ...more,
});
const bazaar = (
  start: number,
  hours: number,
  more: Partial<ComparedEvent> = {}
): ComparedEvent => ({
  title: 'Basar',
  startDate: start,
  endDate: start + hours * HOUR,
  sales: sales(),
  ...more,
});

describe('percentChange', () => {
  it('is whole percent of the earlier value', () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 200)).toBe(-75);
    expect(percentChange(100, 100)).toBe(0);
  });
  it('is none when nothing was sold back then', () => {
    expect(percentChange(80, 0)).toBeUndefined();
    expect(percentChange(0, 0)).toBeUndefined();
  });
});

describe('comparisonNotes (#448)', () => {
  const start = 300 * DAY;
  it('has nothing to add when both bazaars were alike', () => {
    const current = bazaar(start, 4);
    const earlier = bazaar(DAY, 4);
    expect(comparisonNotes({ asOf: start + 5 * HOUR, current, earlier })).toEqual([]);
  });
  it('says only that nothing is stored when the earlier bazaar has no sales', () => {
    const none = sales({ revenue: 0, items: 0, purchases: 0 });
    expect(
      comparisonNotes({
        asOf: start + 5 * HOUR,
        current: bazaar(start, 8),
        earlier: bazaar(DAY, 4, { sales: none }),
      })
    ).toEqual(['noSales']);
    // Nothing sold in the first hour is no missing data
    expect(
      comparisonNotes({
        asOf: start + HOUR,
        current: bazaar(start, 4, { until: start + HOUR }),
        earlier: bazaar(DAY, 4, { until: DAY + HOUR, sales: none }),
        earlierFinal: sales(),
      })
    ).toEqual([]);
  });
  it('explains periods that differ', () => {
    expect(
      comparisonNotes({
        asOf: start + 3 * HOUR,
        current: bazaar(start, 4, { until: start + 3 * HOUR }),
        earlier: bazaar(DAY, 2),
        earlierFinal: sales(),
      })
    ).toEqual(['earlierOver']);
    expect(
      comparisonNotes({
        asOf: start + 9 * HOUR,
        current: bazaar(start, 6),
        earlier: bazaar(DAY, 4),
      })
    ).toEqual(['length']);
    expect(
      comparisonNotes({
        asOf: start + 3 * DAY,
        current: bazaar(start, 48),
        earlier: bazaar(DAY, 4),
      })
    ).toEqual(['days']);
  });
  it('says when it is not known which items were bought together', () => {
    expect(
      comparisonNotes({
        asOf: start + 5 * HOUR,
        current: bazaar(start, 4),
        earlier: bazaar(DAY, 4, { sales: sales({ unassignedItems: 3 }) }),
      })
    ).toEqual(['purchasesUnknown']);
  });
});

it('minutesSince counts whole minutes and none before the start', () => {
  expect(minutesSince(HOUR, HOUR + 119_000)).toBe(1);
  expect(minutesSince(HOUR, 0)).toBe(0);
});
