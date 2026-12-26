import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { getUserFacingErrorMessage } from '../lib/errors';

/** Runs one change at a time and says how it went; true once it is done. */
export function useChange() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = async (change: () => Promise<unknown>, message?: string) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      await change();
      if (message) toast.success(message);
      return true;
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { run, busy };
}

export type RunChange = ReturnType<typeof useChange>['run'];
