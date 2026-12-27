import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/utils';

export type Crumb = { label: string; to: string };

/**
 * The way from the entry in the side menu to a page below it. The page itself comes last,
 * without a link.
 */
export function Breadcrumbs({
  trail,
  current,
  className,
}: {
  /** From the entry in the menu down to the page above this one */
  trail: Crumb[];
  current: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <nav aria-label={t('breadcrumbs')} className={cn('text-sm text-muted-foreground', className)}>
      <ol className="flex min-w-0 flex-wrap items-center gap-x-1">
        {trail.map(({ label, to }, index) => (
          <li key={to} className="flex min-w-0 max-w-full items-center gap-1">
            <Link
              to={to}
              title={label}
              // A bazaar with a long name leaves room for the rest of the way
              className="max-w-xs truncate rounded-sm py-1 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {label}
            </Link>
            <ChevronRight
              aria-hidden
              className={cn('size-3.5 shrink-0', index === trail.length - 1 && 'max-sm:hidden')}
            />
          </li>
        ))}
        {/* On a phone the title right below says it, and the line stays one line */}
        <li aria-current="page" className="min-w-0 truncate py-1 text-foreground max-sm:sr-only">
          {current}
        </li>
      </ol>
    </nav>
  );
}
