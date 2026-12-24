import { Link } from 'react-router-dom';
import { ArrowRight, WifiOff, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../lib/utils';
import { InfoTip } from '../ui/info-tip';
import { ReconnectButton } from './ReconnectButton';

/** The place in the header for notes about the connection */
export const HEADER_STATUS_ID = 'header-status';

/** How long the note stays open before it folds into its icon */
export const OFFLINE_NOTICE_OPEN_MS = 5000;

const TONES = {
  amber: 'border-warning-soft-foreground/30 bg-warning-soft text-warning-soft-foreground',
  destructive: 'border-destructive/40 bg-danger-soft text-destructive',
} as const;

/**
 * A small icon in the header while the connection is gone. Its note opens below it, folds
 * back into the icon after a few seconds and opens again on a tap; the details sit behind
 * an (i), so the page itself stays readable and does not move.
 */
export function OfflineNotice({
  title,
  details,
  pendingPath,
  badge,
  tone = 'amber',
  icon: Icon = WifiOff,
  reconnect = true,
}: {
  title: string;
  details?: ReactNode;
  pendingPath?: string;
  /** A count at the icon, e.g. sales waiting to be booked, and what it counts in words */
  badge?: { count: number; label: string };
  tone?: keyof typeof TONES;
  icon?: LucideIcon;
  reconnect?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const container = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const findSlot = () => setSlot(document.getElementById(HEADER_STATUS_ID));
    findSlot();
    const observer = new MutationObserver(findSlot);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  useEffect(() => {
    if (!open || held) return;
    const timer = window.setTimeout(() => setOpen(false), OFFLINE_NOTICE_OPEN_MS);
    return () => window.clearTimeout(timer);
  }, [open, held]);

  const linkOnly = !!pendingPath && badge?.label === title;
  const note = (
    <div
      ref={container}
      role="status"
      className={cn(
        'relative',
        !slot && 'fixed right-3 top-[calc(1rem+env(safe-area-inset-top))] z-50'
      )}
      onPointerEnter={(event) => event.pointerType === 'mouse' && setHeld(true)}
      onPointerLeave={(event) => event.pointerType === 'mouse' && setHeld(false)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={badge && title !== badge.label ? [title, badge.label].join(' · ') : title}
        className={cn(
          'relative flex h-9 w-9 items-center justify-center rounded-full border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          TONES[tone]
        )}
      >
        <Icon className="h-4 w-4" />
        {badge && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-warning-soft-foreground px-1 text-[0.625rem] font-semibold leading-none text-warning-soft">
            <span aria-hidden>{badge.count}</span>
            <span className="sr-only">{badge.label}</span>
          </span>
        )}
      </button>
      {/* Opens out of the icon and folds back into it */}
      <div
        aria-hidden={!open}
        inert={!open}
        className={cn(
          // On phones in the header beside the icon, so it does not cover the page's title
          'absolute right-[calc(100%+0.5rem)] -top-3 w-max max-w-[calc(100vw-9.5rem)] whitespace-normal text-left text-xs sm:right-0 sm:top-[calc(100%+0.75rem)] sm:max-w-sm origin-right sm:origin-top-right rounded-2xl border px-3 py-1 sm:py-2 sm:text-sm shadow-lg transition-[opacity,transform] duration-300 ease-out',
          TONES[tone],
          open ? 'opacity-100' : 'pointer-events-none -translate-y-2 scale-50 opacity-0'
        )}
      >
        {!linkOnly && (
          <div className="flex items-center gap-1.5">
            <span className="min-w-0 flex-1 font-medium">{title}</span>
            {details && (
              <InfoTip className="text-current/70 hover:bg-current/10 hover:text-current">
                {details}
              </InfoTip>
            )}
            {reconnect && <ReconnectButton tabIndex={open ? undefined : -1} />}
          </div>
        )}
        {open && pendingPath && badge && (
          <Link
            to={pendingPath}
            onClick={() => setOpen(false)}
            className={cn(
              'flex min-h-9 items-center justify-between gap-2 font-semibold underline underline-offset-4',
              !linkOnly && 'mt-1 border-t border-current/20 pt-1'
            )}
          >
            {badge.label}
            <ArrowRight className="size-4 shrink-0" />
          </Link>
        )}
      </div>
    </div>
  );

  return slot ? createPortal(note, slot) : note;
}
