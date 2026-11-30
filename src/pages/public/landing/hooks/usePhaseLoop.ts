import { useEffect, useState } from 'react';

/**
 * Steps through the phases of a small looping demo: phase i lasts durations[i] ms, after the
 * last one it starts over. Paused (and showing the last, complete phase) while `running` is
 * false before it ever ran, e.g. out of view or with reduced motion.
 */
export function usePhaseLoop(durations: number[], running: boolean): number {
  const last = durations.length - 1;
  const [phase, setPhase] = useState(last);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (running && !started) {
      setStarted(true);
      setPhase(0);
    }
  }, [running, started]);

  useEffect(() => {
    if (!running || !started) return;
    const timer = window.setTimeout(
      () => setPhase((current) => (current + 1) % durations.length),
      durations[phase]
    );
    return () => window.clearTimeout(timer);
  }, [running, started, phase, durations]);

  return phase;
}
