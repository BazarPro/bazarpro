import { useMemo } from 'react';
import { api } from '../lib/api/functions';
import { useOptionalQuery, useQuery } from '../lib/api/react';
import type { Doc, Exclusion } from '../lib/api/types';

/** A bazaar the signed-in user takes part in */
export interface MyBazaar {
  event: Doc<'events'>;
  /** Sells there; else the user only helps, or is excluded without items there */
  seller: boolean;
  helper: boolean;
  exclusion?: Exclusion;
  /** New messages of the team */
  unread: number;
}

/**
 * Every bazaar the user sells or helps at, also the past ones: the next first, then those
 * over, the latest first. Undefined while it loads.
 */
export function useMyBazaars(): MyBazaar[] | undefined {
  const selling = useQuery(api.events.getMyRegisteredEvents, { includePast: true }) as
    | Doc<'events'>[]
    | undefined;
  const excluded = useQuery(api.eventExclusions.getMyExcludedEvents, { includePast: true });
  // Those of the own team, among them the bazaars where the user helps
  const team = useOptionalQuery(api.events.getMyEvents, { includePast: true }) as
    | Doc<'events'>[]
    | undefined;
  const roles = useOptionalQuery(
    api.eventRoles.getMyRolesForEvents,
    team?.length ? { eventIds: team.map((event) => event._id) } : 'skip'
  );
  const unread = useQuery(api.broadcasts.getMyUnreadMessages, {});

  return useMemo(() => {
    if (!selling || !excluded) return undefined;
    const helps = new Set(
      (roles ?? [])
        .filter(({ roles: own }) => own.includes('coorganizer') && !own.includes('organizer'))
        .map(({ eventId }) => eventId as string)
    );
    const found = new Map<string, MyBazaar>();
    const add = (event: Doc<'events'>, part: Partial<MyBazaar>) =>
      found.set(event._id, {
        event,
        seller: false,
        helper: helps.has(event._id),
        unread: unread?.[event._id]?.count ?? 0,
        ...found.get(event._id),
        ...part,
      });
    for (const event of selling) add(event, { seller: true });
    for (const { event, exclusion } of excluded) add(event as Doc<'events'>, { exclusion });
    for (const event of team ?? []) if (helps.has(event._id)) add(event, { helper: true });

    const now = Date.now();
    const over = ({ event }: MyBazaar) => event.endDate < now;
    return [...found.values()].sort(
      (a, b) =>
        Number(over(a)) - Number(over(b)) ||
        (over(a) ? b.event.endDate - a.event.endDate : a.event.startDate - b.event.startDate)
    );
  }, [selling, excluded, team, roles, unread]);
}
