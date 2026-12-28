import { useCallback, useSyncExternalStore } from 'react';
import { api } from './api/functions';
import { useMutation, useOptionalQuery } from './api/react';
import type { Id } from './api/types';
import { useDisconnected } from './offlineMode';

/** The register this device books on, and since when: per bazaar, over a reload */
type Choice = { id: Id<'cashRegisters'>; at: number };

const key = (eventId: string) => `bazarpro.register.${eventId}`;
const listeners = new Set<() => void>();
/** Where the storage is closed (private mode), and the same object as long as nothing changes */
const memory = new Map<string, Choice | null>();

function read(eventId: string): Choice | null {
  const known = memory.get(eventId);
  if (known !== undefined) return known;
  let stored: Choice | null = null;
  try {
    const parsed = JSON.parse(localStorage.getItem(key(eventId)) ?? 'null') as Choice | null;
    if (parsed && typeof parsed.id === 'string' && typeof parsed.at === 'number') stored = parsed;
  } catch {
    // Not readable: chosen again
  }
  memory.set(eventId, stored);
  return stored;
}

export function chooseRegister(eventId: string, id: Id<'cashRegisters'> | null): void {
  const choice = id && { id, at: Date.now() };
  memory.set(eventId, choice);
  try {
    if (choice) localStorage.setItem(key(eventId), JSON.stringify(choice));
    else localStorage.removeItem(key(eventId));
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
export function useCashRegister(eventId: Id<'events'>, enabled = true) {
  const choice = useSyncExternalStore(subscribe, () => read(eventId));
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
