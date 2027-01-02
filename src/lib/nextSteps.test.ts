import { describe, expect, it } from 'vitest';
import {
  beforeSteps,
  figuresPhase,
  organizerStepStates,
  settleFigures,
  stepsAllowed,
  ORGANIZER_STEPS,
} from './nextSteps';

const HOUR = 3_600_000;
const step = (ended: boolean, toSettle: number, settled: number, sellers = 5) =>
  organizerStepStates({
    now: 10 * HOUR,
    startDate: HOUR,
    endDate: ended ? 9 * HOUR : 11 * HOUR,
    intakeStarts: 0,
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

describe('the intake step', () => {
  const intake = (over: boolean, waiting: number) =>
    organizerStepStates({
      now: 10 * HOUR,
      startDate: HOUR,
      endDate: over ? 9 * HOUR : 11 * HOUR,
      intakeStarts: 0,
      promoted: true,
      sellers: 5,
      toSettle: 2,
      settled: 0,
      products: 8,
      waiting,
    }).intake;
  it('has nothing open after the bazaar: what was never handed in does not come any more', () => {
    expect(intake(false, 3).done).toBe(false);
    expect(intake(true, 3)).toMatchObject({ done: true, lapsed: true });
    // Nobody handed anything in: not done, and no reproach either
    expect(intake(true, 8)).toMatchObject({ done: false, lapsed: true });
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

describe('the step that is due before the start (#495)', () => {
  const due = (values: Partial<Parameters<typeof organizerStepStates>[0]>) => {
    const states = organizerStepStates({
      now: HOUR,
      startDate: 10 * HOUR,
      endDate: 20 * HOUR,
      intakeStarts: HOUR,
      promoted: false,
      sellers: 5,
      toSettle: 0,
      settled: 0,
      products: 22,
      waiting: 22,
      accepted: 0,
      ...values,
    });
    return ORGANIZER_STEPS.find((step) => states[step].current);
  };
  it('is no longer the promotion once items are handed in', () => {
    expect(due({})).toBe('promote');
    expect(due({ waiting: 10, accepted: 12 })).toBe('intake');
  });
  it('is the sale once everything is taken in: a step that is done is not due', () => {
    expect(due({ waiting: 0, accepted: 22 })).toBe('sale');
    expect(due({ promoted: true, products: 0, waiting: 0 })).toBe('intake');
  });
  it('does not jump ahead when items are taken in weeks before (#490)', () => {
    const early = { intakeStarts: 5 * HOUR };
    expect(due({ ...early, waiting: 21, accepted: 1 })).toBe('promote');
    // All there are so far: more will come, nothing to sell yet
    expect(due({ ...early, promoted: true, waiting: 0, accepted: 22 })).toBe('intake');
  });
  it('is for helpers only what they may do (#481)', () => {
    const desk = stepsAllowed(false, (permission) => permission === 'sale');
    expect(desk).toEqual({
      promote: false,
      sellers: false,
      intake: false,
      sale: true,
      settle: false,
      helpers: false,
    });
    expect(due({ allowed: desk })).toBeUndefined();
    expect(due({ allowed: desk, now: 12 * HOUR })).toBe('sale');
    expect(due({ allowed: desk, now: 21 * HOUR, toSettle: 2 })).toBeUndefined();
  });
});

describe('what comes before the steps', () => {
  const event = { startDate: 100 * HOUR, endDate: 110 * HOUR, visibility: 'public' };
  const first = (extra: object, now = 10, canLead = true) =>
    beforeSteps({ ...event, ...extra } as Parameters<typeof beforeSteps>[0], now * HOUR, canLead);
  it('is a refusal until the start, publishing and the check until the intake', () => {
    expect(first({ approvalStatus: 'rejected' })).toBe('rejected');
    expect(first({ approvalStatus: 'rejected' }, 105)).toBeUndefined();
    expect(first({ approvalStatus: 'pending' })).toBe('pending');
    expect(first({ approvalStatus: 'pending' }, 90)).toBeUndefined();
    expect(first({ approvalStatus: 'pending', heldBack: true })).toBe('unpublished');
    expect(first({ approvalStatus: 'approved' })).toBeUndefined();
    expect(first({ approvalStatus: 'rejected' }, 10, false)).toBeUndefined();
  });
  it('never counts transfers as sellers at the table', () => {
    expect(
      settleFigures({
        toSettle: 5,
        settled: 1,
        toTransfer: 3,
        items: { available: 4, released: 1 },
      } as Parameters<typeof settleFigures>[0])
    ).toEqual({ open: 4, transfers: 3, atTheTable: 1, toReturn: 3 });
  });
});
