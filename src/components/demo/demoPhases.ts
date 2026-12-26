import type { FunctionReturnType } from '../../lib/api/types';
import type { api } from '../../lib/api/functions';

export type DemoOverview = NonNullable<FunctionReturnType<typeof api.demoTools.get>>;
export type DemoEvent = NonNullable<DemoOverview['event']>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type DemoPhase =
  | 'beforeRegistration'
  | 'registration'
  | 'registrationClosed'
  | 'itemsClosed'
  | 'dropoff'
  | 'soon'
  | 'running'
  | 'discounts'
  | 'ended'
  | 'pickup'
  | 'weekLater';

/** The moments of a bazaar worth looking at, in their order; only those it has. */
export function demoPhases(event: DemoEvent): { phase: DemoPhase; at: number }[] {
  const { startDate: start, endDate: end } = event;
  const opens = event.registrationStartsAt;
  const closes = event.registrationEndsAt;
  // As the backend: without a time of its own, items are announced until the last
  // drop-off ends, else until the start
  const itemsClose = event.itemRegistrationEndsAt ?? event.lastDropoffEnd ?? start;

  const phases: { phase: DemoPhase; at: number }[] = [];
  const add = (phase: DemoPhase, at: number) => phases.push({ phase, at });

  if (opens != null) add('beforeRegistration', opens - HOUR);
  const lastJoin = Math.min(closes ?? start, start) - HOUR;
  add('registration', Math.max(Math.min(start - 14 * DAY, lastJoin), (opens ?? 0) + MINUTE));
  if (closes != null && closes < start) add('registrationClosed', closes + MINUTE);
  if (itemsClose < start) add('itemsClosed', itemsClose + MINUTE);
  if (event.dropoffStart != null) {
    add('dropoff', (event.dropoffStart + (event.dropoffEnd ?? start)) / 2);
  }
  // The reminders of the evening before are due by then, at whatever hour it is now
  add('soon', start - 2 * HOUR);
  add('running', start + Math.min(HOUR, (end - start) / 2));
  const discounts = event.discountStartsAt;
  if (discounts != null && discounts > start && discounts < end) {
    add('discounts', discounts + MINUTE);
  }
  add('ended', end + 10 * MINUTE);
  if (event.pickupStart != null && event.pickupEnd != null) {
    add('pickup', (event.pickupStart + event.pickupEnd) / 2);
  }
  add('weekLater', end + 7 * DAY);
  return phases.sort((a, b) => a.at - b.at);
}

/** The last moment that has passed; before the first one none. */
export function currentPhase(event: DemoEvent, now: number): DemoPhase | undefined {
  return demoPhases(event)
    .filter(({ at }) => at <= now)
    .at(-1)?.phase;
}

/** By how many minutes the bazaar has to move so that `at` has just passed. */
export function minutesUntilNow(at: number, now: number): number {
  return Math.floor((now - at) / MINUTE);
}
