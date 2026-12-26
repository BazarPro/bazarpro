import type { ReactNode } from 'react';

/** How many payouts and how much money, large at the top of a payout dialog. */
export function Figures({
  count,
  total,
  children,
}: {
  count: string;
  total: string;
  children?: ReactNode;
}) {
  return (
    <div
      className="rounded-xl border bg-muted/40 px-4 py-3 tabular-nums"
      data-testid="payout-figures"
    >
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="font-medium">{count}</span>
        <span className="text-2xl font-bold">{total}</span>
      </p>
      {children && <p className="text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}
