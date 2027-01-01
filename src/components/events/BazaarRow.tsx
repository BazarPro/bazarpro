import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { dateLocale } from '../../i18n/format';
import { startsIn } from '../../lib/eventWhen';
import { cn } from '../../lib/utils';
import { formatEventPlace } from '../../shared/eventJsonLd';
import type { BazaarCardProps } from './BazaarCard';
import { APP_CARD_PARTS } from './appCardParts';
import { useBazaarFacts } from './bazaarFacts';

const { Picture, Link } = APP_CARD_PARTS;

/**
 * A bazaar found, as a row of the list: picture, when, name, where, and whether one can sell
 * there. The whole row opens the bazaar; `actions` lie above it.
 */
export function BazaarRow({
  found: { event, distance },
  from,
  to,
  categories,
  badge,
  actions,
}: Omit<BazaarCardProps, 'status'>) {
  const { t } = useTranslation('events');
  const { now, over, soon, kindLine, date, registration, facts } = useBazaarFacts(
    event,
    categories
  );
  const oneDay =
    new Date(event.startDate).toDateString() === new Date(event.endDate).toDateString();
  const weekday = new Date(event.startDate).toLocaleDateString(dateLocale(), { weekday: 'short' });
  const place = event.city
    ? [event.postalCode, event.city].filter(Boolean).join(' ')
    : formatEventPlace(event);
  return (
    <article className="group relative grid grid-cols-[6rem_minmax(0,1fr)] gap-x-4 gap-y-3 rounded-lg py-4 has-[[data-card-link]:focus-visible]:ring-[3px] has-[[data-card-link]:focus-visible]:ring-ring sm:grid-cols-[11rem_minmax(0,1fr)_auto] sm:gap-x-6 sm:py-5">
      <div className="relative row-span-2 size-24 overflow-hidden rounded-xl bg-muted sm:row-span-1 sm:h-28 sm:w-44">
        <Picture
          event={event}
          sizes="(min-width: 640px) 176px, 96px"
          className={cn(
            'size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]',
            over && 'grayscale'
          )}
        />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-primary">
          {oneDay ? `${weekday}, ${date}` : date}
        </p>
        <h3
          className="line-clamp-2 text-lg font-bold leading-snug wrap-anywhere"
          title={event.title}
        >
          <Link
            event={event}
            from={from}
            to={to}
            data-card-link
            className="decoration-2 underline-offset-4 outline-none after:absolute after:inset-0 after:content-[''] group-hover:underline"
          >
            {event.title}
          </Link>
        </h3>
        <p className="line-clamp-1 text-sm text-muted-foreground">
          {place}
          {distance !== undefined && (
            <span className="font-semibold text-foreground">
              {' · '}
              {distance < 5
                ? t('finder.nearby')
                : t('finder.away', { km: Math.round(distance / 5) * 5 })}
            </span>
          )}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          {soon && (
            <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-semibold text-success-soft-foreground">
              {soon}
            </span>
          )}
          {badge ??
            (over ? (
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">
                {t('finder.over')}
              </span>
            ) : registration.blocked ? null : event.accessCode || registration.region ? (
              // Not for everybody: no green promise, the region itself is named beside it
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">
                {t(event.accessCode ? 'finder.needsCode' : 'finder.regionOnly')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-semibold text-success-soft-foreground">
                <Check className="size-3 shrink-0" />
                {t(registration.applies ? 'finder.applicationOpen' : 'finder.canSell')}
              </span>
            ))}
          <span>
            {/* With a button to join, the button says why one cannot */}
            {[!over && !badge && !actions && registration.blocked, ...facts]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
        {kindLine && (
          <p className="mt-1 truncate text-sm text-muted-foreground max-sm:hidden">{kindLine}</p>
        )}
      </div>
      <div className="col-start-2 flex flex-wrap items-center gap-3 empty:hidden sm:col-start-3 sm:flex-col sm:items-end sm:justify-center">
        {!over && !soon && (
          <span className="text-sm text-muted-foreground max-sm:hidden">
            {startsIn(event.startDate, now)}
          </span>
        )}
        {actions && <div className="relative z-10 flex max-sm:w-full">{actions}</div>}
      </div>
    </article>
  );
}
