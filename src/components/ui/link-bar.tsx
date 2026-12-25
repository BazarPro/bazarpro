import { ChevronRight, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/** One line that says where something stands and leads to its page. */
export function LinkBar({
  to,
  icon: Icon,
  title,
  text,
  action,
  testId,
}: {
  to: string;
  icon: LucideIcon;
  title: string;
  text: string;
  /** What to do there, while something is left to do */
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <Link
      to={to}
      data-testid={testId}
      className="group flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{title}</span>
        <span className="text-muted-foreground max-sm:block">
          <span className="max-sm:hidden"> · </span>
          {text}
        </span>
      </span>
      {action && (
        <span className="shrink-0 font-medium text-primary dark:text-foreground">{action}</span>
      )}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
