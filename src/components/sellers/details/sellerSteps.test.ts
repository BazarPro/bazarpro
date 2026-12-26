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

describe('sellerSteps', () => {
  it('has nothing to do for a seller without items', () => {
    expect(kinds(vendor(), items(), false)).toEqual([]);
    expect(kinds(vendor(), items(), true)).toEqual([]);
  });

  it('checks the proof and the ID card before the items are accepted', () => {
    const open = vendor({
      detailsRecorded: false,
      feeGroup: { id: 'g', label: 'Verein', pending: true, byRole: false },
    });
    expect(kinds(open, items('announced', 'announced'), false)).toEqual([
      'feeGroup',
      'idCheck',
      'accept',
    ]);
    // Too late to accept
    expect(kinds(open, items('announced'), true)).toEqual(['feeGroup']);
  });

  it('does not pay out while items are still on sale, then gives back and pays', () => {
    const sold = vendor({ settlement: 'due', payout: 12.5 });
    expect(kinds(sold, items('available', 'sold'), false)).toEqual([]);
    expect(sellerSteps(sold, items('available', 'sold'), true)).toEqual([
      { kind: 'return', count: 1, needs: 'return' },
      { kind: 'payOut', amount: 12.5, needs: 'payout' },
    ]);
    // All sold: nothing to wait for
    expect(kinds(sold, items('sold'), false)).toEqual(['payOut']);
  });

  it('collects what the seller owes, and names no amount that is hidden', () => {
    const owes = vendor({ settlement: 'due', payout: -3 });
    expect(sellerSteps(owes, items('returned'), true)[0]).toMatchObject({
      kind: 'collect',
      amount: 3,
    });
    const hidden = vendor({ settlement: 'due', payout: 0, amountsHidden: true });
    expect(sellerSteps(hidden, items('sold'), true)).toEqual([{ kind: 'settle', needs: 'payout' }]);
  });

  it('is done once settled', () => {
    const paid = vendor({ settlement: 'settled', paid: true, payout: 12 });
    expect(kinds(paid, items('sold', 'returned'), true)).toEqual([]);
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
