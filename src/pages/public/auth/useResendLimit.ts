import { useEffect, useState } from 'react';

const MAX_RESEND_ATTEMPTS = 3;
const RESEND_COOLDOWN_MS = 15 * 60 * 1000;

/**
 * How often the verification code may be sent again (login and registration): after
 * MAX_RESEND_ATTEMPTS a pause of RESEND_COOLDOWN_MS, counted down every second.
 */
export function useResendLimit() {
  const [attempts, setAttempts] = useState(0);
  const [blockedUntil, setBlockedUntil] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());

  const remainingSeconds =
    blockedUntil && blockedUntil > now ? Math.ceil((blockedUntil - now) / 1000) : 0;

  useEffect(() => {
    if (!blockedUntil) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [blockedUntil]);

  useEffect(() => {
    if (blockedUntil && Date.now() >= blockedUntil) {
      setBlockedUntil(null);
      setAttempts(0);
    }
  }, [now, blockedUntil]);

  /** Counts a code sent again; true when that was the last one before the pause. */
  const countSent = () => {
    const next = attempts + 1;
    setAttempts(next);
    if (next < MAX_RESEND_ATTEMPTS) return false;
    setBlockedUntil(Date.now() + RESEND_COOLDOWN_MS);
    return true;
  };

  return { isBlocked: remainingSeconds > 0, remainingSeconds, countSent };
}
