import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { BackButton } from '../navigation/BackButton';

/**
 * Title of a page, with its actions on the right. A page that is not in the side menu has an
 * arrow back in front of it.
 */
export function PageHeader({
  title,
  description,
  actions,
  back,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Shows the arrow to the page before; this one if there is none, e.g. after a link in a mail */
  back?: string;
  className?: string;
}) {
  const heading = (
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
      {description && <div className="mt-1 text-muted-foreground">{description}</div>}
    </div>
  );
  return (
    <div
      className={cn(
        'flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between',
        className
      )}
    >
      {back === undefined ? (
        heading
      ) : (
        <div className="flex min-w-0 items-start gap-1">
          <BackButton arrowOnly fallbackPath={back} />
          {heading}
        </div>
      )}
      {actions}
    </div>
  );
}
