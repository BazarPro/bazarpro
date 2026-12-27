import { describe, expect, it } from 'vitest';
import type { VendorWithCalculations } from '../../../lib/api/types';
import type { VolunteerPlan } from '../../../shared/volunteers';
import { countItems, promisedBy, sellerSteps } from './sellerSteps';

const vendor = (changes: Partial<VendorWithCalculations> = {}) =>
  ({
    _id: 'v1',
    paid: false,
    payout: 0,
    settlement: 'nothingHandedIn',
    ...changes,
  }) as VendorWithCalculations;
const items = (...statuses: string[]) => countItems(statuses.map((status) => ({ status })));
const kinds = (...args: Parameters<typeof sellerSteps>) => sellerSteps(...args).map((s) => s.kind);

describe('countItems', () => {
  it('leaves rejected items out and counts everything handed in as accepted', () => {
    expect(items('announced', 'available', 'available', 'sold', 'returned', 'rejected')).toEqual({
      registered: 5,
      announced: 1,
      accepted: 4,
      sold: 1,
      toReturn: 2,
      toDonate: 0,
      returned: 1,
      donated: 0,
      rejected: 1,
    });
  });
});

describe('countItems with donations', () => {
  it('keeps what stays as a donation apart from what goes back', () => {
    const counts = countItems([
      { status: 'available' },
      { status: 'available', donationReleased: true },
      { status: 'donated', donationReleased: true },
    ]);
    expect(counts).toMatchObject({ accepted: 3, toReturn: 1, toDonate: 1, donated: 1 });
  });
});

const RUNNING = { over: false, closed: false };
const OVER = { over: true, closed: false };

describe('sellerSteps', () => {
  it('has nothing to do for a seller without items', () => {
    expect(kinds(vendor(), items(), RUNNING)).toEqual([]);
    expect(kinds(vendor(), items(), OVER)).toEqual([]);
  });

  it('checks the proof and the ID card before the items are accepted', () => {
    const open = vendor({
      detailsRecorded: false,
      feeGroup: { id: 'g', label: 'Verein', pending: true, byRole: false },
    });
    expect(kinds(open, items('announced', 'announced'), RUNNING)).toEqual([
      'feeGroup',
      'idCheck',
      'accept',
    ]);
    // Too late to accept
    expect(kinds(open, items('announced'), OVER)).toEqual(['feeGroup']);
  });

  it('does not pay out while items are still on sale, then gives back and pays', () => {
    const sold = vendor({ settlement: 'due', payout: 12.5 });
    expect(kinds(sold, items('available', 'sold'), RUNNING)).toEqual([]);
    expect(sellerSteps(sold, items('available', 'sold'), OVER)).toEqual([
      { kind: 'return', count: 1, needs: 'return' },
      { kind: 'payOut', amount: 12.5, needs: 'payout' },
    ]);
    // All sold: nothing to wait for
    expect(kinds(sold, items('sold'), RUNNING)).toEqual(['payOut']);
  });

  it('collects what the seller owes, and names no amount that is hidden', () => {
    const owes = vendor({ settlement: 'due', payout: -3 });
    expect(sellerSteps(owes, items('returned'), OVER)[0]).toMatchObject({
      kind: 'collect',
      amount: 3,
    });
    const hidden = vendor({ settlement: 'due', payout: 0, amountsHidden: true });
    expect(sellerSteps(hidden, items('sold'), OVER)).toEqual([{ kind: 'settle', needs: 'payout' }]);
  });

  it('collects a fee that is paid before the sale, and pays by transfer without cash', () => {
    const seller = vendor({ prepaidFeeDue: 4, settlement: 'due', payout: 20 });
    expect(sellerSteps(seller, items('available'), RUNNING)).toEqual([
      { kind: 'fee', amount: 4, needs: 'intake' },
    ]);
    expect(kinds({ ...seller, payoutMethod: 'transfer' }, items('sold'), OVER)).toEqual([
      'fee',
      'transfer',
    ]);
  });

  it('asks nobody to give items back long after the bazaar', () => {
    const closed = { over: true, closed: true };
    expect(kinds(vendor(), items('available'), closed)).toEqual([]);
  });

  it('is done once settled', () => {
    const paid = vendor({ settlement: 'settled', paid: true, payout: 12 });
    expect(kinds(paid, items('sold', 'returned'), OVER)).toEqual([]);
  });
});

describe('promisedBy', () => {
  it("lists only the seller's own entries by time", () => {
    const plan = {
      tasks: [
        { id: 'late', title: 'Abbau', starts: 20 },
        { id: 'early', title: 'Kuchen', starts: 10 },
      ],
      entries: [
        { id: '1', taskId: 'late', userId: 'v1' },
        { id: '2', taskId: 'early', userId: 'v1' },
        { id: '3', taskId: 'early', userId: 'v2' },
      ],
    } as unknown as VolunteerPlan;
    expect(promisedBy(plan, 'v1').map(({ task }) => task.title)).toEqual(['Kuchen', 'Abbau']);
  });
});
