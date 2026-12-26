import { CalendarDays, MapPin } from 'lucide-react';
import type { ReactNode } from 'react';
import { sharedLocale } from '../../../i18n/format';
import { formatBerlinRange } from '../../../shared/berlinTime';
import type { GuestEvent } from '../../../shared/volunteers';

/** The page behind a link for helpers without an account: the bazaar, then what to do. */
export function GuestEventCard({
  event,
  eyebrow,
  children,
}: {
  event: GuestEvent;
  eyebrow: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-xl space-y-6 rounded-xl border bg-card p-5 sm:p-8">
      <header className="space-y-3">
        <div className="space-y-1">
          <p className="text-sm font-medium text-primary">{eyebrow}</p>
          <h1 className="break-words text-2xl font-semibold">{event.title}</h1>
        </div>
        <ul className="space-y-1.5 text-sm text-muted-foreground">
          <li className="flex items-start gap-2">
            <CalendarDays aria-hidden className="mt-0.5 size-4 shrink-0" />
            {formatBerlinRange(event.startDate, event.endDate, sharedLocale())}
          </li>
          {event.place && (
            <li className="flex items-start gap-2">
              <MapPin aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 break-words">{event.place}</span>
            </li>
          )}
        </ul>
      </header>
      {children}
    </div>
  );
}
