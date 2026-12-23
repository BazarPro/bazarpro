/**
 * Fee groups (features.feeGroups, #302): sellers with own fees instead of the bazaar's,
 * e.g. club members or helpers. Each group has its own fees ("5 % instead of 10 %"), not a
 * discount. The backend has the same rules (backend/src/modules/fee_groups.rs).
 */

/** How a seller gets into a group */
export type FeeGroupAssignment = 'selfDeclared' | 'helpers' | 'manual' | 'shifts';

export interface FeeGroup {
  id: string;
  /** Chosen by the organizer, e.g. "Vereinsmitglieder" or "Helfer" */
  label: string;
  /** Percent of each sale for this group */
  commission: number;
  /** Least commission in € per sold item; unset: none, also when the bazaar has one */
  minCommission?: number;
  /** € per accepted item; unset: no intake fee */
  intakeFee?: number;
  /** Own fee cap; unset: the bazaar's */
  maxFeesPerSeller?: number;
  /** Own item limit per seller; unset: the bazaar's */
  maxItemsPerSeller?: number;
  /**
   * `selfDeclared`: the seller says so when joining, the team checks it at the intake.
   * `helpers`: everyone the organizer appointed as helper, and whom they put in by hand.
   * At most one such group per bazaar.
   * `manual`: only whom the organizer puts in by hand.
   * `shifts`: who finished `minimum` shifts of the volunteer plan. Lowers only the
   * commission; not together with `helpers`.
   */
  assignment: FeeGroupAssignment;
  /** Shown to sellers, e.g. "Mitgliedsausweis bei der Abgabe zeigen" */
  proofHint?: string;
  /** `shifts`: from so many confirmed shifts on */
  minimum?: number;
  /** `shifts`: supplies brought count instead of shifts */
  supplies?: boolean;
}

/** Fee groups of a bazaar, the lower fees for helpers not counted */
export const MAX_FEE_GROUPS = 8;
/** Steps of lower fees by finished shifts */
export const MAX_SHIFT_STEPS = 8;

/** Lower fees for helpers: by role or by what they did, set apart from the other groups */
export const isForHelpers = (group: Pick<FeeGroup, 'assignment'>) =>
  group.assignment === 'helpers' || group.assignment === 'shifts';

/** The fees one seller pays: the bazaar's or those of their group. */
export interface GroupFees {
  commission: number;
  minCommission?: number;
  intakeFee?: number;
  maxFeesPerSeller?: number;
  maxItemsPerSeller?: number;
}

interface FeesEvent {
  commission: number;
  features?: {
    minCommission?: number;
    intakeFee?: number;
    maxFeesPerSeller?: number;
    maxItemsPerSeller?: number;
    feeGroups?: FeeGroup[];
  };
}

export function eventFees(event: FeesEvent): GroupFees {
  const features = event.features ?? {};
  return {
    commission: event.commission,
    minCommission: features.minCommission || undefined,
    intakeFee: features.intakeFee && features.intakeFee > 0 ? features.intakeFee : undefined,
    maxFeesPerSeller: features.maxFeesPerSeller,
    maxItemsPerSeller: features.maxItemsPerSeller,
  };
}

/** The fees of a group; cap and item limit fall back to the bazaar's. */
export function groupFees(event: FeesEvent, group: FeeGroup): GroupFees {
  const base = eventFees(event);
  if (group.assignment === 'shifts') {
    // Finished shifts lower only the commission; 0 % means no least commission either
    return {
      ...base,
      commission: group.commission,
      minCommission: group.commission > 0 ? base.minCommission : undefined,
    };
  }
  return {
    commission: group.commission,
    minCommission: group.minCommission || undefined,
    intakeFee: group.intakeFee && group.intakeFee > 0 ? group.intakeFee : undefined,
    maxFeesPerSeller: group.maxFeesPerSeller ?? base.maxFeesPerSeller,
    maxItemsPerSeller: group.maxItemsPerSeller ?? base.maxItemsPerSeller,
  };
}

/** Lower commission first, then lower least commission, then lower intake fee, then lower cap (as the backend sorts). */
export function compareFees(a: GroupFees, b: GroupFees): number {
  return (
    a.commission - b.commission ||
    (a.minCommission ?? 0) - (b.minCommission ?? 0) ||
    (a.intakeFee ?? 0) - (b.intakeFee ?? 0) ||
    (a.maxFeesPerSeller ?? Infinity) - (b.maxFeesPerSeller ?? Infinity) ||
    0
  );
}

/**
 * The group whose fees apply: the chosen one and, for helpers, the helper groups; the
 * cheapest. None when the bazaar's own fees are cheaper still: a group never costs more.
 */
export function appliedGroup(
  event: FeesEvent,
  chosen: string | undefined,
  helper: boolean
): FeeGroup | undefined {
  const cheapest = (event.features?.feeGroups ?? [])
    .filter((group) => group.id === chosen || (helper && group.assignment === 'helpers'))
    .sort((a, b) => compareFees(groupFees(event, a), groupFees(event, b)))[0];
  if (!cheapest) return undefined;
  return compareFees(eventFees(event), groupFees(event, cheapest)) < 0 ? undefined : cheapest;
}

/** Helpers are in their group by role: every helper group after the first is one too many. */
export function extraHelperGroups(groups: Pick<FeeGroup, 'assignment'>[]): number[] {
  return groups.flatMap((group, index) => (group.assignment === 'helpers' ? [index] : [])).slice(1);
}

/** A new id for a group: short, URL-safe, unique enough within one bazaar */
export function newFeeGroupId(): string {
  return `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
