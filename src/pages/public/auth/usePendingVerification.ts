import { useCallback, useState } from 'react';

/** As long as the code in the mail is valid */
const VALID_MS = 15 * 60 * 1000;
const KEY = 'bazarpro:pending-verification';

function load(): string | null {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as {
      email?: unknown;
      until?: unknown;
    } | null;
    if (typeof stored?.email === 'string' && Number(stored.until) > Date.now()) return stored.email;
    localStorage.removeItem(KEY);
  } catch {
    // No storage, or nothing readable in it
  }
  return null;
}

/**
 * The address waiting for its code, like useState. It survives a reload: on a phone the
 * browser drops the page while the user looks up the code in the mail app.
 */
export function usePendingVerification() {
  const [email, setState] = useState(load);
  const setEmail = useCallback((next: string | null) => {
    setState(next);
    try {
      if (next === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify({ email: next, until: Date.now() + VALID_MS }));
    } catch {
      // Only until the reload then
    }
  }, []);
  return [email, setEmail] as const;
}
