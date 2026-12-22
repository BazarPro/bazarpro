import { describe, expect, it } from 'vitest';
import { organizerStepStates, settlementProgress } from './nextSteps';

const HOUR = 3_600_000;
const step = (ended: boolean, toSettle: number, settled: number, sellers = 5) =>
  organizerStepStates({
    now: 10 * HOUR,
    startDate: HOUR,
    endDate: ended ? 9 * HOUR : 11 * HOUR,
    promoted: true,
    sellers,
    toSettle,
    settled,
    products: 8,
    waiting: 0,
  }).settle;

describe('settlementProgress (#330)', () => {
  it('counts only sellers with sales or fees', () => {
    expect(
      settlementProgress([
        { hasMoney: true, paid: true },
        { hasMoney: true, paid: false },
        // Settled with 0 € by the cron, and never handed in
        { hasMoney: false, paid: true },
        { hasMoney: false, paid: false },
      ])
    ).toEqual({ toSettle: 2, settled: 1 });
  });
});

describe('the settlement step', () => {
  it('is due after the bazaar while a seller with money is open', () => {
    expect(step(true, 2, 1)).toEqual({ done: false, current: true });
  });
  it('is done once they are settled, whatever the other sellers did', () => {
    expect(step(true, 2, 2)).toEqual({ done: true, current: false });
    expect(step(true, 0, 0)).toEqual({ done: true, current: false });
  });
  it('is not done while the bazaar runs or without sellers', () => {
    expect(step(false, 2, 2).done).toBe(false);
    expect(step(true, 0, 0, 0).done).toBe(false);
  });
});
