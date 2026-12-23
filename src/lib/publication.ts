import type { Doc } from './api/types';

/** Whether others know of a bazaar yet: `planned` has a time, `held` waits for the organizer. */
export type Publication = 'published' | 'planned' | 'held';

export function publication(
  event: Pick<Doc<'events'>, 'heldBack' | 'publishAt'>,
  now: number
): Publication {
  if (!event.heldBack) return 'published';
  if (event.publishAt === undefined) return 'held';
  return event.publishAt <= now ? 'published' : 'planned';
}

/** Tomorrow at 10, or halfway to a bazaar that begins before; NaN without a start. */
export function suggestPublication(now: number, start: number): number {
  const morning = new Date(now + 24 * 3600 * 1000).setHours(10, 0, 0, 0);
  return start <= morning ? now + (start - now) / 2 : morning;
}
