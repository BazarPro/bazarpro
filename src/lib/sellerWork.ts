import type { VendorWithCalculations } from './api/types';
import { settlementEndsAt } from './settlementTime';

/** Smaller amounts are none: the sums come from the backend as floats */
const NOTHING = 0.005;

export type OpenMoney = {
  /**
   * In cash at the table, by bank transfer, in a file for the bank already, the seller pays the
   * bazaar, or only the settlement is missing (also when the viewer may not see amounts)
   */
  kind: 'payOut' | 'transfer' | 'onTheWay' | 'collect' | 'settle';
  /** In €, missing when hidden from the viewer */
  amount?: number;
};

/** What the team still has to do for a seller; the one answer for the list and their page. */
export type SellerWork = {
  /** Items to be handed in */
  intake: number;
  /** Unsold items to give back */
  giveBack: number;
  /** Fees the seller pays when handing in, in € */
  fee: number;
  money: OpenMoney | null;
};

export type WorkTimes = {
  /** Selling is over: what is left goes back, nothing more is taken in */
  over: boolean;
  /** So long after the bazaar that nobody comes for their items any more */
  closed: boolean;
};

export function workTimes(endDate: number | undefined, now: number): WorkTimes {
  const over = endDate !== undefined && endDate <= now;
  return { over, closed: over && settlementEndsAt(endDate) <= now };
}

function openMoney(vendor: VendorWithCalculations): OpenMoney | null {
  if (vendor.paid) return null;
  const shown = (amount: number) => (vendor.amountsHidden ? {} : { amount });
  // Money on its way comes first: paying it again would be the worst mistake
  if (vendor.pendingTransfer) {
    return { kind: 'onTheWay', ...shown(vendor.pendingTransfer.amount) };
  }
  if (vendor.settlement !== 'due') return null;
  const { payout } = vendor;
  if (payout < -NOTHING) return { kind: 'collect', ...shown(-payout) };
  if (vendor.payoutMethod === 'transfer' && (payout > NOTHING || vendor.amountsHidden)) {
    return { kind: 'transfer', ...shown(payout) };
  }
  if (vendor.amountsHidden || payout <= NOTHING) return { kind: 'settle' };
  return { kind: 'payOut', amount: payout };
}

export function sellerWork(
  vendor: VendorWithCalculations,
  { over, closed }: WorkTimes
): SellerWork {
  const due = vendor.prepaidFeeDue ?? 0;
  return {
    intake: over || vendor.paid ? 0 : (vendor.itemsAnnounced ?? 0),
    // Until the end they are still on sale
    giveBack: !over || closed ? 0 : (vendor.itemsLeft ?? 0) + (vendor.itemsUnconfirmed ?? 0),
    fee: due > NOTHING ? due : 0,
    money: openMoney(vendor),
  };
}

/** One filter of the seller list; each seller can be in several of them */
export const WORK_FILTERS = ['intake', 'return', 'payout', 'transfer', 'fee', 'done'] as const;
export type WorkFilter = (typeof WORK_FILTERS)[number];

export function matchesWork(
  vendor: VendorWithCalculations,
  work: SellerWork,
  filter: WorkFilter
): boolean {
  const { money } = work;
  switch (filter) {
    case 'intake':
      return work.intake > 0;
    case 'return':
      return work.giveBack > 0;
    // What is paid at the table; transfers have a filter of their own, so nobody is paid twice
    case 'payout':
      return !!money && money.kind !== 'transfer' && money.kind !== 'onTheWay';
    case 'transfer':
      return money?.kind === 'transfer' || money?.kind === 'onTheWay';
    case 'fee':
      return work.fee > 0;
    case 'done':
      return (
        (vendor.settlement === 'settled' || vendor.settlement === 'clear') &&
        !money &&
        work.intake + work.giveBack + work.fee === 0
      );
  }
}

/** Money that goes to the seller's account: nobody hands it over at the table. */
export const goesByTransfer = (vendor: VendorWithCalculations): boolean =>
  !vendor.paid &&
  (!!vendor.pendingTransfer || (vendor.payoutMethod === 'transfer' && vendor.payout > NOTHING));
