import type { NextStep } from '../components/ui/next-steps';
import type { EventOverview } from './api/types';
import type { HelperPermission } from '../shared/constants';
import { eventPhase } from '../shared/eventPhase';
import { intakeStart } from './intakeTime';

/**
 * At most one step is due now: the first one marked. Two rules may hold at once, e.g. no
 * promotion yet while sellers are already there; the roadmap would show two yellow stops.
 */
export function keepFirstCurrent(steps: NextStep[]): NextStep | undefined {
  const current = steps.find((step) => step.current);
  for (const step of steps) step.current = step === current;
  return current;
}

/** The organizer's way through a bazaar, in the order of the roadmap and the menu. */
export const ORGANIZER_STEPS = [
  'promote',
  'sellers',
  'helpers',
  'intake',
  'sale',
  'settle',
] as const;
export type OrganizerStep = (typeof ORGANIZER_STEPS)[number];

export interface OrganizerStepState {
  done: boolean;
  current: boolean;
  /** Past its use, e.g. promotion once the bazaar runs: no reproach for it */
  lapsed?: boolean;
}

/** Places left in shifts; a cake missing on a list of supplies holds nothing up */
export const helpersMissing = (missing: EventOverview['missingHelpers'] = []): number =>
  missing.filter((one) => !one.supplies).reduce((sum, one) => sum + one.missing, 0);

/** What `organizerStepStates` needs of the overview's figures. */
export function stepFigures({
  promoted,
  sellers,
  toSettle,
  settled,
  items,
  missingHelpers,
}: EventOverview) {
  return {
    promoted,
    sellers,
    toSettle,
    settled,
    products: items.total,
    waiting: items.announced,
    accepted: items.available + items.sold,
    missingHelpers: helpersMissing(missingHelpers),
  };
}

/**
 * Which steps the viewer may take (#481): the overview and the menu offer a helper only those
 * the organizer allows them.
 */
export function stepsAllowed(
  canLead: boolean,
  can: (permission: HelperPermission) => boolean
): Record<OrganizerStep, boolean> {
  return {
    promote: canLead,
    sellers: canLead,
    helpers: canLead,
    intake: can('intake'),
    sale: can('sale'),
    settle: can('payout'),
  };
}

export type FiguresPhase = 'prepare' | 'intake' | 'sale' | 'wrapUp';

/**
 * Which figures matter now on the bazaar's overview (#431). By the start and end like
 * everywhere; before the start the intake runs once its time has come, not with the first
 * item taken in: that may be weeks before (#490).
 */
export function figuresPhase(
  event: {
    startDate: number;
    endDate: number;
    sellerLogistics?: { dropoffStart?: number | undefined } | undefined;
  },
  now: number
): FiguresPhase {
  const phase = eventPhase(event, now);
  if (phase === 'ended') return 'wrapUp';
  if (phase === 'running') return 'sale';
  return intakeStart(event) <= now ? 'intake' : 'prepare';
}

/**
 * What is done and what is due now, for the roadmap on the bazaar's overview and the dot in
 * the menu: both have to name the same step.
 */
export function organizerStepStates({
  now,
  startDate,
  endDate,
  intakeStarts,
  promoted,
  sellers,
  toSettle,
  settled,
  products,
  waiting,
  accepted = 0,
  missingHelpers = 0,
  allowed,
}: {
  now: number;
  startDate: number;
  endDate: number;
  /** When items are handed in (intakeStart): what comes in weeks before is no intake yet */
  intakeStarts: number;
  promoted: boolean;
  sellers: number;
  /** Sellers with sales or fees to settle (#330), and of them those already settled */
  toSettle: number;
  settled: number;
  /** Items of the bazaar, and of them those announced but not handed in yet */
  products: number;
  waiting: number;
  /** Items the team took in */
  accepted?: number;
  /** Places left in shifts still to come */
  missingHelpers?: number;
  /** The steps the viewer may take; only one of these is due for them */
  allowed?: Record<OrganizerStep, boolean>;
}): Record<OrganizerStep, OrganizerStepState> {
  const hasStarted = startDate <= now;
  const hasEnded = endDate < now;
  const intakeRuns = hasStarted || intakeStarts <= now;
  // More may be announced and handed in until then
  const allTakenIn = intakeRuns && products > 0 && waiting === 0;
  const states: Record<OrganizerStep, OrganizerStepState> = {
    promote: {
      done: promoted,
      // First thing to do: sellers and visitors need to hear of the bazaar. Once items are
      // handed in, the intake is what matters
      current: !hasStarted && !promoted && !(intakeRuns && accepted > 0),
      lapsed: hasStarted,
    },
    sellers: {
      done: sellers > 0,
      current: !hasStarted && promoted && sellers === 0,
    },
    helpers: {
      done: missingHelpers === 0,
      // Only in the time before: once items are handed in, the intake is what matters
      current: !intakeRuns && promoted && sellers > 0 && missingHelpers > 0,
      lapsed: hasStarted,
    },
    intake: {
      // What was never handed in is no task any more once the bazaar is over
      done: allTakenIn || (hasEnded && products > waiting),
      current: !hasStarted && sellers > 0 && !allTakenIn,
      lapsed: hasEnded,
    },
    // Everything is there: the sale comes next, also before it starts
    sale: { done: hasEnded, current: !hasEnded && (hasStarted || allTakenIn) },
    settle: {
      // Until the end further sellers may get something to settle
      done: hasEnded && sellers > 0 && settled === toSettle,
      current: hasEnded && settled < toSettle,
    },
  };
  // One step at most is due now: the first one the viewer may take
  const first = ORGANIZER_STEPS.find((step) => states[step].current && (allowed?.[step] ?? true));
  for (const step of ORGANIZER_STEPS) states[step].current = step === first;
  return states;
}
