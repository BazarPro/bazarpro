import type { NextStep } from '../components/ui/next-steps';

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
export const ORGANIZER_STEPS = ['promote', 'sellers', 'intake', 'sale', 'settle'] as const;
export type OrganizerStep = (typeof ORGANIZER_STEPS)[number];

export interface OrganizerStepState {
  done: boolean;
  current: boolean;
  /** Past its use, e.g. promotion once the bazaar runs: no reproach for it */
  lapsed?: boolean;
}

/**
 * What is done and what is due now, for the roadmap on the bazaar's overview and the dot in
 * the menu: both have to name the same step.
 */
export function organizerStepStates({
  now,
  startDate,
  endDate,
  promoted,
  sellers,
  settled,
  products,
  waiting,
}: {
  now: number;
  startDate: number;
  endDate: number;
  promoted: boolean;
  /** Sellers of the bazaar, and of them those already settled */
  sellers: number;
  settled: number;
  /** Items of the bazaar, and of them those announced but not handed in yet */
  products: number;
  waiting: number;
}): Record<OrganizerStep, OrganizerStepState> {
  const hasStarted = startDate <= now;
  const hasEnded = endDate < now;
  const states: Record<OrganizerStep, OrganizerStepState> = {
    promote: {
      done: promoted,
      // First thing to do: sellers and visitors need to hear of the bazaar
      current: !hasStarted && !promoted,
      lapsed: hasStarted,
    },
    sellers: {
      done: sellers > 0,
      current: !hasStarted && promoted && sellers === 0,
    },
    intake: {
      done: products > 0 && waiting === 0,
      current: !hasStarted && sellers > 0,
    },
    sale: { done: hasEnded, current: hasStarted && !hasEnded },
    settle: {
      done: sellers > 0 && settled === sellers,
      current: hasEnded && settled < sellers,
    },
  };
  // One step at most is due now: the first one
  const first = ORGANIZER_STEPS.find((step) => states[step].current);
  for (const step of ORGANIZER_STEPS) states[step].current = step === first;
  return states;
}
