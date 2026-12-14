import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

/**
 * The buttons of a long form, always in reach: stays at the lower edge of the screen, above
 * the phone's tab bar, its buttons clear of what stands out of that bar. Spans the width of the page content (see `main` in ResponsiveSidebar).
 */
export function StickyActionBar({
  children,
  className,
  variant = 'edge',
}: {
  children: ReactNode;
  className?: string;
  variant?: 'edge' | 'form';
}) {
  return (
    <div
      className={cn(
        'sticky z-20 flex flex-wrap items-center gap-3 px-4 pt-3 backdrop-blur',
        variant === 'form'
          ? 'bottom-[calc(var(--bottom-inset,0px)+var(--tab-bar-bulge,0px)+0.75rem)] mb-3 rounded-xl border bg-card/95 pb-3 shadow-lg md:px-5'
          : 'bottom-[var(--bottom-inset,0px)] -mx-4 border-t bg-background/95 pb-[calc(0.75rem+var(--tab-bar-bulge,0px))] md:-mx-6 md:px-6 lg:-mx-8 lg:px-8',
        className
      )}
    >
      {children}
    </div>
  );
}
