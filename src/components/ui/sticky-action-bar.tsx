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
  /** `phone`: in the page's flow on larger screens, where the buttons are in sight anyway */
  variant?: 'edge' | 'form' | 'phone';
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3',
        variant === 'phone'
          ? 'max-sm:sticky max-sm:bottom-[var(--bottom-inset,0px)] max-sm:z-20 max-sm:-mx-4 max-sm:border-t max-sm:bg-background/95 max-sm:px-4 max-sm:pt-3 max-sm:pb-[calc(0.75rem+var(--tab-bar-bulge,0px))] max-sm:backdrop-blur'
          : 'sticky z-20 px-4 pt-3 backdrop-blur',
        variant === 'form' &&
          'bottom-[calc(var(--bottom-inset,0px)+var(--tab-bar-bulge,0px)+0.75rem)] mb-3 rounded-xl border bg-card/95 pb-3 shadow-lg md:px-5',
        variant === 'edge' &&
          'bottom-[var(--bottom-inset,0px)] -mx-4 border-t bg-background/95 pb-[calc(0.75rem+var(--tab-bar-bulge,0px))] md:-mx-6 md:px-6 lg:-mx-8 lg:px-8',
        className
      )}
    >
      {children}
    </div>
  );
}
