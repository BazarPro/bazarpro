import { MarketItem } from '../../../../../components/illustrations/MarketScene';
import { BrandMark } from '../../../../../components/layout/BrandMark';
import { PrintedLabel } from '../../../../../components/products/PrintedLabel';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '../../../../../lib/utils';

// Handlebar grip in the bicycle drawing's cropped viewBox.
const TAG_ANCHOR = { left: '59%', top: '16%' };

/** Bike with an optional element (usually a HangTag) hanging from the handlebar grip. */
export function BikeWithTag({ tag, className }: { tag?: ReactNode; className?: string }) {
  return (
    <div className={cn('relative', className)}>
      <MarketItem item="bike" className="w-full" />
      {tag && (
        <div className="absolute -translate-x-1/2" style={TAG_ANCHOR}>
          {tag}
        </div>
      )}
    </div>
  );
}

/** The sort mark of the examples, the same as in the wizard and on the features page */
export const EXAMPLE_SORT_CODE = 66_647;

interface HangTagProps {
  /** As on the label sheet: `small` (clothes, landscape) or `standard` (large labels) */
  format?: 'small' | 'standard';
  title: string;
  /** e.g. the size of clothes, printed big on small labels */
  size?: string;
  /** Printed without "€" on small labels, as on the sheet */
  price?: number;
  /** The seller's sort mark, to sort the unsold items back */
  sortCode?: number;
  className?: string;
  /** Overlay over the QR code, e.g. a scan line */
  overlay?: ReactNode;
  /** e.g. a width that follows the scene */
  style?: CSSProperties;
}

/**
 * A label as it comes out of the printer (PrintedLabel, the layout of the PDF), hanging on
 * a string. Everything scales with the tag's width.
 */
export function HangTag({
  format = 'standard',
  title,
  size,
  price,
  sortCode,
  className,
  overlay,
  style,
}: HangTagProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center',
        format === 'small' ? 'w-[5.5rem]' : 'w-[4.5rem]',
        className
      )}
      style={style}
    >
      {/* The string in tag yellow, like the one of the logo */}
      <span className="h-3 w-0.5 rounded-full bg-tag" />
      <PrintedLabel
        format={format}
        label={{ title, size, price, sortCode }}
        overlay={overlay}
        className="w-full rounded-[3px] shadow-lg ring-1 ring-black/10"
      />
    </div>
  );
}

/**
 * An ordinary smartphone in iPhone proportions (outer size 71.6 x 147.6 mm). Only the width varies
 * between scenes; the screen follows the theme.
 */
export function PhoneFrame({
  children,
  className,
  screenClassName,
  short = false,
}: {
  children: ReactNode;
  className?: string;
  screenClassName?: string;
  /** On small screens a shorter screen: the phone is wider there, the content stays the same */
  short?: boolean;
}) {
  return (
    <div
      className={cn(
        'relative rounded-[1.9rem]',
        short ? 'aspect-[71.6/124] sm:aspect-[71.6/147.6]' : 'aspect-[71.6/147.6]',
        'bg-zinc-900 p-[5px] shadow-2xl ring-1 ring-black/20 dark:bg-zinc-700 dark:ring-white/10',
        className
      )}
    >
      <span className="absolute -right-[3px] top-[22%] h-[9%] w-[3px] rounded-r bg-zinc-800 dark:bg-zinc-600" />
      <span className="absolute -left-[3px] top-[18%] h-[6%] w-[3px] rounded-l bg-zinc-800 dark:bg-zinc-600" />
      <div
        className={cn(
          'relative flex h-full flex-col overflow-hidden rounded-[1.55rem] bg-background text-foreground',
          screenClassName
        )}
      >
        <div className="relative z-20 flex shrink-0 items-center justify-between px-3 pb-0.5 pt-1.5 text-[0.5rem] font-semibold">
          <span>9:41</span>
          <span className="absolute left-1/2 top-1.5 h-3.5 w-[32%] -translate-x-1/2 rounded-full bg-black" />
          <span className="flex items-center gap-1">
            <span className="flex items-end gap-px" aria-hidden="true">
              <span className="h-1 w-0.5 rounded-sm bg-current" />
              <span className="h-1.5 w-0.5 rounded-sm bg-current" />
              <span className="h-2 w-0.5 rounded-sm bg-current" />
            </span>
            <span className="relative flex h-2 w-3.5 items-center rounded-[3px] border border-current p-px">
              <span className="h-full w-[80%] rounded-[1px] bg-current" />
              <span className="absolute -right-[3px] top-1/2 h-1 w-0.5 -translate-y-1/2 rounded-r-sm bg-current" />
            </span>
          </span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        <span className="mx-auto mb-1 mt-auto h-1 w-1/3 shrink-0 rounded-full bg-current opacity-30" />
      </div>
    </div>
  );
}

/** App bar of the BazarPro web app inside a phone screen. */
export function AppBar({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-1.5 border-b px-3 py-1.5">
      <BrandMark compact className="h-3 w-3" />
      <span className="truncate text-[0.6rem] font-bold">{title}</span>
    </div>
  );
}

/** "Photo" of the bike outside (same colors in both themes). */
export function BikePhoto({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'flex items-end justify-center bg-gradient-to-b from-sky-100 to-blue-50 dark:from-slate-800 dark:to-slate-900 px-2 pb-1.5 text-zinc-800',
        className
      )}
    >
      <MarketItem item="bike" className="w-full text-zinc-800" />
    </div>
  );
}
