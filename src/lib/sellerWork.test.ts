import { describe, expect, it } from 'vitest';
import type { VendorWithCalculations } from './api/types';
import { goesByTransfer, matchesWork, sellerWork, WORK_FILTERS, workTimes } from './sellerWork';

const RUNNING = { over: false, closed: false };
const OVER = { over: true, closed: false };

const vendor = (changes: Partial<VendorWithCalculations> = {}) =>
  ({
    _id: 'v1',
    paid: false,
    payout: 0,
    settlement: 'nothingHandedIn',
    ...changes,
  }) as VendorWithCalculations;

const filters = (seller: VendorWithCalculations, times = OVER) =>
  WORK_FILTERS.filter((filter) => matchesWork(seller, sellerWork(seller, times), filter));

describe('what is open for a seller', () => {
  it('takes in until the end and gives back after it', () => {
    const seller = vendor({ itemsAnnounced: 3, itemsLeft: 2, itemsUnconfirmed: 1 });
    expect(filters(seller, RUNNING)).toEqual(['intake']);
    expect(filters(seller)).toEqual(['return']);
    expect(sellerWork(seller, OVER).giveBack).toBe(3);
    // Months later nobody comes for them any more
    expect(sellerWork(seller, { over: true, closed: true }).giveBack).toBe(0);
  });

  it('keeps who gets a transfer apart from who is paid at the table', () => {
    const due = vendor({ settlement: 'due', payout: 20 });
    expect(filters(due)).toEqual(['payout']);
    expect(goesByTransfer(due)).toBe(false);
    const transfer = { ...due, payoutMethod: 'transfer' as const };
    expect(filters(transfer)).toEqual(['transfer']);
    expect(goesByTransfer(transfer)).toBe(true);
  });

  it('never pays in cash what is in a file for the bank', () => {
    const seller = vendor({
      settlement: 'due',
      payout: 20,
      payoutMethod: 'cash',
      pendingTransfer: { exportedAt: 1, amount: 18 },
    });
    expect(filters(seller)).toEqual(['transfer']);
    expect(sellerWork(seller, OVER).money).toEqual({ kind: 'onTheWay', amount: 18 });
    expect(goesByTransfer(seller)).toBe(true);
  });

  it('collects at the table from who owes, also when they chose a transfer', () => {
    const seller = vendor({ settlement: 'due', payout: -3, payoutMethod: 'transfer' });
    expect(sellerWork(seller, OVER).money).toEqual({ kind: 'collect', amount: 3 });
    expect(goesByTransfer(seller)).toBe(false);
  });

  it('is done only when nothing at all is left', () => {
    const paid = vendor({ settlement: 'settled', paid: true, payout: 12 });
    expect(filters(paid)).toEqual(['done']);
    expect(filters({ ...paid, itemsLeft: 1 })).toEqual(['return']);
    expect(filters(vendor({ prepaidFeeDue: 2, settlement: 'clear' }))).toEqual(['fee']);
    // Nothing handed in is not done either: nobody dealt with them
    expect(filters(vendor())).toEqual([]);
  });

  it('names no amount that is hidden from the viewer', () => {
    const seller = vendor({ settlement: 'due', payoutMethod: 'transfer', amountsHidden: true });
    expect(sellerWork(seller, OVER).money).toEqual({ kind: 'transfer' });
  });
});

it('knows when a bazaar is over', () => {
  expect(workTimes(undefined, 10)).toEqual(RUNNING);
  expect(workTimes(20, 10)).toEqual(RUNNING);
  expect(workTimes(10, 10)).toEqual(OVER);
  expect(workTimes(0, 400 * 86_400_000)).toEqual({ over: true, closed: true });
});
