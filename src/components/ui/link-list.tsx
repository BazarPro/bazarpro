import { ChevronRight, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/utils';

/** Rows with fine lines between them instead of a box around each */
export function LinkList({ className, ...props }: React.HTMLAttributes<HTMLUListElement>) {
  return <ul className={cn('divide-y border-y', className)} {...props} />;
}

/**
 * One row that leads somewhere: a small icon, what it is, one line about it. The whole row is
 * the link (`to`) or the button (`onClick`). `leading` replaces the icon, e.g. a picture.
 */
export function LinkRow({
  icon: Icon,
  leading,
  title,
  text,
  trailing,
  to,
  state,
  onClick,
  tone = 'default',
  className,
  ...props
}: {
  icon?: LucideIcon;
  leading?: ReactNode;
  title: ReactNode;
  text?: ReactNode;
  /** On the right in front of the arrow, e.g. an amount or a badge */
  trailing?: ReactNode;
  to?: string;
  state?: unknown;
  onClick?: () => void;
  /** `alert`: something is wrong or presses, on its own ground */
  tone?: 'default' | 'alert';
  className?: string;
  'data-testid'?: string;
  /** A row that is a choice */
  'aria-pressed'?: boolean;
}) {
  const content = (
    <>
      {leading ??
        (Icon && (
          <span
            className={cn(
              'flex size-10 shrink-0 items-center justify-center rounded-lg',
              tone === 'alert'
                ? 'bg-card/70 text-warning-soft-foreground'
                : 'bg-primary/10 text-primary dark:bg-primary/20'
            )}
          >
            <Icon className="size-5" aria-hidden />
          </span>
        ))}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold leading-snug wrap-anywhere">{title}</span>
        {text && (
          <span
            className={cn(
              'block text-sm wrap-anywhere',
              tone === 'default' && 'text-muted-foreground'
            )}
          >
            {text}
          </span>
        )}
      </span>
      {trailing && <span className="shrink-0 text-right tabular-nums">{trailing}</span>}
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        aria-hidden
      />
    </>
  );
  const row = cn(
    'group flex min-h-14 w-full items-center gap-3 px-2 py-2.5 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring',
    tone === 'alert'
      ? 'rounded-xl bg-warning-soft px-3 text-warning-soft-foreground hover:brightness-95 dark:hover:brightness-110'
      : 'hover:bg-muted/60',
    className
  );
  return (
    <li>
      {to ? (
        <Link to={to} state={state} className={row} {...props}>
          {content}
        </Link>
      ) : (
        <button type="button" onClick={onClick} className={cn(row, 'cursor-pointer')} {...props}>
          {content}
        </button>
      )}
    </li>
  );
}
