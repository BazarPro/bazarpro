import { describe, expect, it } from 'vitest';
import { figuresPhase, organizerStepStates } from './nextSteps';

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

describe('figuresPhase (#431)', () => {
  const event = { startDate: 100 * HOUR, endDate: 110 * HOUR };
  it('follows the start and the end of the bazaar', () => {
    expect(figuresPhase(event, 70 * HOUR)).toBe('prepare');
    expect(figuresPhase(event, 100 * HOUR)).toBe('sale');
    expect(figuresPhase(event, 111 * HOUR)).toBe('wrapUp');
  });
  it('is the intake by the time of the drop-off, not with a first item weeks before (#490)', () => {
    const withDropoff = { ...event, sellerLogistics: { dropoffStart: 50 * HOUR } };
    expect(figuresPhase(withDropoff, 49 * HOUR)).toBe('prepare');
    expect(figuresPhase(withDropoff, 50 * HOUR)).toBe('intake');
    // Without times for it: the day before
    expect(figuresPhase(event, 75 * HOUR)).toBe('prepare');
    expect(figuresPhase(event, 76 * HOUR)).toBe('intake');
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
