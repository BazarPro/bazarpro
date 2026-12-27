import type { VendorWithCalculations } from '../../../lib/api/types';
import type { HelperPermission } from '../../../shared/constants';
import type { VolunteerPlan } from '../../../shared/volunteers';
import { sellerWork, type OpenMoney, type WorkTimes } from '../../../lib/sellerWork';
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
  kind: 'feeGroup' | 'idCheck' | 'accept' | 'fee' | 'return' | OpenMoney['kind'];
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
  times: WorkTimes
): SellerStep[] {
  const steps: SellerStep[] = [];
  const { fee, money } = sellerWork(vendor, times);
  if (vendor.feeGroup?.pending) steps.push({ kind: 'feeGroup', needs: 'intake' });
  if (!times.over && !vendor.paid && items.announced > 0) {
    if (needsIdCheck(vendor)) steps.push({ kind: 'idCheck', needs: 'intake' });
    steps.push({ kind: 'accept', count: items.announced, needs: 'intake' });
  }
  if (fee > 0) {
    steps.push({ kind: 'fee', needs: 'intake', amount: fee });
  }
  const giveBack = items.toReturn + (vendor.itemsUnconfirmed ?? 0);
  if (times.over && !times.closed && giveBack > 0) {
    steps.push({ kind: 'return', count: giveBack, needs: 'return' });
  }
  const nothingLeft = items.announced + items.toReturn + items.toDonate === 0;
  if (money && (times.over || nothingLeft || money.kind === 'onTheWay')) {
    steps.push({ ...money, needs: 'payout' });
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
