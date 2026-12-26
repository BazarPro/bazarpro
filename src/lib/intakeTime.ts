import { resolveEventFeatures } from '../shared/eventFeatures';

const DAY_MS = 24 * 60 * 60 * 1000;

interface IntakeTimes {
  startDate: number;
  sellerLogistics?: { dropoffStart?: number | undefined } | undefined;
}
type IntakeEvent = IntakeTimes & Parameters<typeof resolveEventFeatures>[0];

/** When the intake begins: with the drop-off, at bazaars without times for it the day before. */
export const intakeStart = (event: IntakeTimes): number =>
  event.sellerLogistics?.dropoffStart ?? event.startDate - DAY_MS;

/**
 * The first day items are expected while that is more than a day off, else undefined. Taking
 * one in can put it online and let visitors reserve it, so the team is asked whether they
 * really have it (#490). It is only asked: some take items in early on purpose.
 */
export function earlyIntake(event: IntakeEvent | null | undefined, now: number) {
  if (!event) return undefined;
  const opens = event.sellerLogistics?.dropoffStart ?? event.startDate;
  const early = now < opens - DAY_MS;
  if (!early) return undefined;
  const { publicCatalog, reservations } = resolveEventFeatures(event);
  return {
    opens,
    dropoff: event.sellerLogistics?.dropoffStart !== undefined,
    online: publicCatalog,
    reservable: publicCatalog && reservations,
  };
}
