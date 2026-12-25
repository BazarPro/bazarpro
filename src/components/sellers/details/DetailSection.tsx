import type { ReactNode } from 'react';
import { cn } from '../../../lib/utils';

/** One block of the seller details: a heading, its link on the right, and what is in it. */
export function DetailSection({
  title,
  action,
  children,
  className,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('space-y-3 px-5 py-4', className)}>
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h3 className="flex items-center gap-1 text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A row "label: value" inside a `<dl>` of a section */
export function DetailRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
