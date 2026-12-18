import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

/** "12 / 50 Plätze" with a short bar that turns yellow once every place is taken. */
export function Meter({
  icon,
  taken,
  limit,
  unit,
  label,
  leftText,
  fullText,
  testId,
}: {
  icon: ReactNode;
  taken: number;
  limit: number;
  unit: string;
  label: string;
  leftText: string;
  fullText: string;
  testId?: string;
}) {
  const full = taken >= limit;
  return (
    <div
      className="flex min-w-0 items-center gap-2"
      data-testid={testId}
      title={full ? fullText : leftText}
    >
      <span className="text-muted-foreground">{icon}</span>
      <span className="whitespace-nowrap tabular-nums">
        <span className="font-semibold">{taken}</span>
        <span className="text-muted-foreground"> / {limit}</span> {unit}
      </span>
      <span
        className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(taken, limit)}
        aria-label={label}
      >
        <span
          className={cn(
            'block h-full rounded-full',
            full ? 'bg-warning-soft-foreground' : 'bg-muted-foreground'
          )}
          style={{ width: `${Math.min(100, (taken / limit) * 100)}%` }}
        />
      </span>
      <span
        className={cn('text-xs', full ? 'font-medium text-warning-soft-foreground' : 'sr-only')}
      >
        {full ? fullText : leftText}
      </span>
    </div>
  );
}
