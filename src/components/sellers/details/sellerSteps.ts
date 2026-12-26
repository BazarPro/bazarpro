import type { VendorWithCalculations } from '../../../lib/api/types';
import type { HelperPermission } from '../../../shared/constants';
import type { VolunteerPlan } from '../../../shared/volunteers';
import { needsIdCheck } from '../../../lib/walkInDetails';

/** How the seller's items stand at the bazaar */
export type ItemCounts = {
  /** All but the rejected ones */
  registered: number;
  /** Not handed in yet */
  announced: number;
  accepted: number;
  sold: number;
  /** Unsold and still at the bazaar */
  toReturn: number;
  /** The same, but it stays as a donation (#423) */
  toDonate: number;
  returned: number;
  donated: number;
  rejected: number;
};

export function countItems(items: { status: string; donationReleased?: boolean }[]): ItemCounts {
  const count = (status: string) => items.filter((item) => item.status === status).length;
  const announced = count('announced');
  const toDonate = items.filter(
    (item) => item.status === 'available' && item.donationReleased
  ).length;
  const toReturn = count('available') - toDonate;
  const sold = count('sold');
  const returned = count('returned');
  const donated = count('donated');
  const accepted = toReturn + toDonate + sold + returned + donated;
  return {
    registered: announced + accepted,
    announced,
    accepted,
    sold,
    toReturn,
    toDonate,
    returned,
    donated,
    rejected: count('rejected'),
  };
}

export type SellerStep = {
  kind: 'feeGroup' | 'idCheck' | 'accept' | 'return' | 'payOut' | 'collect' | 'settle';
  count?: number;
  /** In €, only for a viewer who may see it */
  amount?: number;
  /** The right it takes; others only see that it is open */
  needs: HelperPermission;
};

/**
 * What the team still has to do for the seller, in the order it happens. Only what is due
 * now: giving back and paying out come when the bazaar is over, or as soon as nothing of the
 * seller is left to sell.
 */
export function sellerSteps(
  vendor: VendorWithCalculations,
  items: ItemCounts,
  over: boolean
): SellerStep[] {
  const steps: SellerStep[] = [];
  if (vendor.feeGroup?.pending) steps.push({ kind: 'feeGroup', needs: 'intake' });
  if (!over && !vendor.paid && items.announced > 0) {
    if (needsIdCheck(vendor)) steps.push({ kind: 'idCheck', needs: 'intake' });
    steps.push({ kind: 'accept', count: items.announced, needs: 'intake' });
  }
  if (over && items.toReturn > 0) {
    steps.push({ kind: 'return', count: items.toReturn, needs: 'return' });
  }
  const nothingLeft = items.announced + items.toReturn + items.toDonate === 0;
  // The backend says whether money is due (#330)
  if (vendor.settlement === 'due' && (over || nothingLeft)) {
    const owed = vendor.payout;
    if (vendor.amountsHidden || Math.abs(owed) <= 0.005) {
      steps.push({ kind: 'settle', needs: 'payout' });
    } else {
      steps.push({
        kind: owed > 0 ? 'payOut' : 'collect',
        amount: Math.abs(owed),
        needs: 'payout',
      });
    }
  }
  return steps;
}

/** The seller's entries in the plan with their tasks, in the order of time */
export function promisedBy(plan: VolunteerPlan, sellerId: string) {
  const tasks = new Map(plan.tasks.map((task) => [task.id, task]));
  return plan.entries
    .flatMap((entry) => {
      const task = entry.userId === sellerId ? tasks.get(entry.taskId) : undefined;
      return task ? [{ entry, task }] : [];
    })
    .sort((a, b) => a.task.starts - b.task.starts);
}
