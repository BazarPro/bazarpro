import { useCallback, useSyncExternalStore } from 'react';
import { api } from './api/functions';
import { useMutation, useOptionalQuery } from './api/react';
import type { Id } from './api/types';
import { useDisconnected } from './offlineMode';

/** The register this device books on, and since when: per bazaar, over a reload */
type Choice = { id: Id<'cashRegisters'>; at: number };

/**
 * Where the desk sells and where money is paid out may differ: whoever pays out from the one
 * must not move the sales of the other. Until chosen, payouts suggest the register of the desk.
 */
export type RegisterUse = 'sale' | 'payout';

const key = (eventId: string, use: RegisterUse = 'sale') =>
  `bazarpro.register.${use === 'payout' ? 'payout.' : ''}${eventId}`;
const listeners = new Set<() => void>();
/** Where the storage is closed (private mode), and the same object as long as nothing changes */
const memory = new Map<string, Choice | null>();

function read(eventId: string, use: RegisterUse): Choice | null {
  const known = memory.get(key(eventId, use));
  if (known !== undefined) return known;
  let stored: Choice | null = null;
  try {
    const parsed = JSON.parse(localStorage.getItem(key(eventId, use)) ?? 'null') as Choice | null;
    if (parsed && typeof parsed.id === 'string' && typeof parsed.at === 'number') stored = parsed;
  } catch {
    // Not readable: chosen again
  }
  memory.set(key(eventId, use), stored);
  return stored;
}

export function chooseRegister(
  eventId: string,
  id: Id<'cashRegisters'> | null,
  use: RegisterUse = 'sale'
): void {
  const choice = id && { id, at: Date.now() };
  memory.set(key(eventId, use), choice);
  try {
    if (choice) localStorage.setItem(key(eventId, use), JSON.stringify(choice));
    else localStorage.removeItem(key(eventId, use));
  } catch {
    // Kept in memory only
  }
  listeners.forEach((listener) => listener());
}

/** For tests */
export const resetRegisterChoice = () => memory.clear();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * The cash registers of a bazaar and the one this device books on. With one register (or none)
 * there is nothing to choose: the backend books on it.
 */
export function useCashRegister(
  eventId: Id<'events'>,
  { enabled = true, use = 'sale' }: { enabled?: boolean; use?: RegisterUse } = {}
) {
  const choice = useSyncExternalStore(
    subscribe,
    () => read(eventId, use) ?? (use === 'payout' ? read(eventId, 'sale') : null)
  );
  // Older backends do not know them
  const registers = useOptionalQuery(api.cashRegisters.list, enabled ? { eventId } : 'skip');
  const take = useMutation(api.cashRegisters.take);
  const leave = useMutation(api.cashRegisters.leave);
  const disconnected = useDisconnected();
  const several = (registers?.length ?? 0) > 1;
  const current = several ? registers?.find((register) => register._id === choice?.id) : undefined;
  return {
    registers: registers ?? [],
    /** Only then is there something to choose */
    several,
    current,
    /** For a booking; nothing: the backend takes the only one, or books on none */
    registerId: current?._id,
    /** Somebody else sat down at it after this device did */
    takenOver:
      !!current?.holder && !current.mine && (current.since ?? 0) > (choice?.at ?? 0)
        ? current.holder
        : undefined,
    /** I am at it from now on; without a connection only this device knows */
    take: useCallback(
      async (registerId: Id<'cashRegisters'>) => {
        if (!disconnected) await take({ eventId, registerId });
        chooseRegister(eventId, registerId);
      },
      [disconnected, take, eventId]
    ),
    /** The next one takes over */
    leave: useCallback(
      async (registerId: Id<'cashRegisters'>) => {
        if (!disconnected) await leave({ eventId, registerId });
        chooseRegister(eventId, null);
      },
      [disconnected, leave, eventId]
    ),
  };
}
