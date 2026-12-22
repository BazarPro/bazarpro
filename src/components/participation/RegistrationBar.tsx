import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Lock, LockOpen, Settings2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { StatusDot, type RegistrationTone } from './StatusDot';

interface RegistrationBarProps {
  title: string;
  testId: string;
  detailsId?: string;
  tone: RegistrationTone;
  statusText: string;
  statusDetail: string;
  children: ReactNode;
  controls?: {
    open: boolean;
    saving: boolean;
    toggle: () => Promise<void>;
    label: string;
    action: string;
    edit: string;
    href: string;
  };
}

export function RegistrationBar({
  title,
  testId,
  detailsId,
  tone,
  statusText,
  statusDetail,
  children,
  controls,
}: RegistrationBarProps) {
  const [expanded, setExpanded] = useState(false);
  return (
    <section
      aria-label={title}
      className="rounded-xl border bg-card shadow-xs"
      data-testid={testId}
    >
      <div
        data-testid={detailsId}
        className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 text-sm sm:px-5"
      >
        {/* Open or not: the one thing to see first; on phones it opens the rest */}
        <div className="relative flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
          <StatusDot tone={tone} />
          <span>
            <span className="font-semibold">{statusText}</span>
            <span className="text-muted-foreground max-sm:block">
              <span className="max-sm:hidden"> · </span>
              {statusDetail}
            </span>
          </span>
          {(controls || children) && (
            <button
              type="button"
              className="ml-auto shrink-0 after:absolute after:inset-0 sm:hidden"
              aria-label={statusText}
              aria-expanded={expanded}
              onClick={() => setExpanded((open) => !open)}
            >
              <ChevronDown
                aria-hidden
                className={cn(
                  'ml-auto size-4 shrink-0 transition-transform sm:hidden',
                  expanded && 'rotate-180'
                )}
              />
            </button>
          )}
        </div>
        <div
          className={cn(
            'contents',
            !expanded && 'max-sm:hidden',
            expanded &&
              'max-sm:flex max-sm:w-full max-sm:flex-col max-sm:items-start max-sm:gap-2.5'
          )}
        >
          {children}
          {controls && (
            <div className="flex items-center gap-1 sm:ml-auto">
              <Button
                variant={controls.open ? 'outline' : 'default'}
                size="sm"
                disabled={controls.saving}
                onClick={() => void controls.toggle()}
                aria-label={controls.label}
              >
                {controls.open ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
                {controls.action}
              </Button>
              <Button asChild variant="ghost" size="icon" className="size-8">
                <Link to={controls.href} aria-label={controls.edit} title={controls.edit}>
                  <Settings2 className="size-4" />
                </Link>
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
