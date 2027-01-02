import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { BackButton } from '../navigation/BackButton';
import { Breadcrumbs, type Crumb } from '../navigation/Breadcrumbs';

/**
 * Title of a page, with its actions on the right: for lists, settings and forms. Pages with
 * one thing due now open with a `PageBand` instead. A page that is not in the side menu has an
 * arrow back in front of it, one below another page also the way there (`trail`).
 */
export function PageHeader({
  title,
  description,
  actions,
  back,
  trail,
  current,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Shows the arrow to the page before; this one if there is none, e.g. after a link in a mail */
  back?: string;
  /** The pages above this one, from the entry in the side menu on; brings the arrow along */
  trail?: Crumb[];
  /** This page in the trail, where `title` is no plain text */
  current?: string;
  className?: string;
}) {
  const above = back ?? trail?.at(-1)?.to;
  const heading = (
    <div className="min-w-0">
      <h1 className="text-[1.625rem] font-extrabold leading-tight tracking-tight sm:text-[2rem]">
        {title}
      </h1>
      {description && <div className="mt-1 text-muted-foreground">{description}</div>}
    </div>
  );
  const header = (
    <div
      className={cn(
        'flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between',
        !trail && className
      )}
    >
      {above === undefined ? (
        heading
      ) : (
        <div className="flex min-w-0 items-start gap-1">
          <BackButton arrowOnly fallbackPath={above} />
          {heading}
        </div>
      )}
      {actions}
    </div>
  );
  if (!trail) return header;
  return (
    <div className={cn('space-y-1', className)}>
      <Breadcrumbs trail={trail} current={current ?? (typeof title === 'string' ? title : '')} />
      {header}
    </div>
  );
}
