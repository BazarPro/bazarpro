import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

/** The lines of a sports hall, where most bazaars take place: quiet, only at the right edge */
function HallLines() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 600 320"
      preserveAspectRatio="xMaxYMid slice"
      className="pointer-events-none absolute inset-y-0 right-0 -z-10 h-full w-full max-w-2xl opacity-25 sm:opacity-40"
      fill="none"
      strokeWidth="3"
    >
      <g stroke="white" strokeOpacity="0.45">
        <path d="M300 0V320M430 0V320M560 0V320" />
        <circle cx="430" cy="160" r="86" />
      </g>
      <path d="M190 330C290 190 420 120 620 176" stroke="var(--on-dark-warn)" strokeOpacity="0.6" />
      <path d="M0 292H620" stroke="var(--tag)" strokeOpacity="0.7" />
    </svg>
  );
}

/**
 * The blue band at the top of a page: what is due now, big, with the one yellow button
 * (`Button`) and at most one or two quiet ones beside it (`variant="band"`). In the app a
 * rounded panel; `bleed` runs across the page, for pages without the side menu.
 */
export function PageBand({
  eyebrow,
  title,
  text,
  actions,
  bleed = false,
  className,
  children,
  ...props
}: {
  /** Small line above, e.g. "Noch 12 Tage" */
  eyebrow?: ReactNode;
  title: ReactNode;
  text?: ReactNode;
  actions?: ReactNode;
  bleed?: boolean;
} & Omit<React.HTMLAttributes<HTMLElement>, 'title'>) {
  return (
    <section
      className={cn(
        'relative isolate overflow-hidden bg-brand-panel text-white',
        !bleed && 'rounded-2xl',
        className
      )}
      {...props}
    >
      <HallLines />
      <div
        className={cn(
          bleed
            ? 'mx-auto max-w-5xl px-4 py-7 sm:py-12'
            : 'px-5 py-6 sm:px-8 sm:py-9 [@media(max-height:500px)]:py-5'
        )}
      >
        {eyebrow && <p className="mb-1.5 text-sm font-semibold text-white/90">{eyebrow}</p>}
        <h1 className="max-w-2xl text-balance text-[1.75rem] font-extrabold leading-[1.1] tracking-tight sm:text-4xl">
          {title}
        </h1>
        {text && (
          <div className="mt-2 max-w-xl text-pretty text-white/85 sm:text-lg/relaxed">{text}</div>
        )}
        {actions && (
          // White focus rings: the action colour can hardly be told from the band
          <div className="mt-5 flex [--ring:#fff] flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            {actions}
          </div>
        )}
        {children}
      </div>
    </section>
  );
}
