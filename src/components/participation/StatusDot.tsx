import { cn } from '../../lib/utils';

export type RegistrationTone = 'open' | 'full' | 'waiting' | 'closed';

/** The dot before "Offen" or "Geschlossen" of a registration; it pulses while open. */
export function StatusDot({ tone }: { tone: RegistrationTone }) {
  return (
    <span className="relative flex size-2.5 shrink-0" aria-hidden>
      {tone === 'open' && (
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" />
      )}
      <span
        className={cn(
          'relative inline-flex size-2.5 rounded-full',
          tone === 'open' && 'bg-success',
          tone === 'full' && 'bg-warning-soft-foreground',
          tone === 'waiting' && 'bg-muted-foreground',
          tone === 'closed' && 'bg-muted-foreground/50'
        )}
      />
    </span>
  );
}
