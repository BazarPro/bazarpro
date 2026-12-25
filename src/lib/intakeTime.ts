const DAY_MS = 24 * 60 * 60 * 1000;

interface IntakeTimes {
  startDate: number;
  sellerLogistics?: { dropoffStart?: number | undefined } | undefined;
}

/** When the intake begins: with the drop-off, at bazaars without times for it the day before. */
export const intakeStart = (event: IntakeTimes): number =>
  event.sellerLogistics?.dropoffStart ?? event.startDate - DAY_MS;

/**
 * The first day items are expected while that is more than a day off, else undefined. Taking
 * one in puts it online and lets visitors reserve it, so the team is asked whether they
 * really have it (#490). It is only asked: some take items in early on purpose.
 */
export function earlyIntake(event: IntakeTimes | null | undefined, now: number) {
  if (!event) return undefined;
  const opens = event.sellerLogistics?.dropoffStart ?? event.startDate;
  return now < opens - DAY_MS
    ? { opens, dropoff: event.sellerLogistics?.dropoffStart !== undefined }
    : undefined;
}
