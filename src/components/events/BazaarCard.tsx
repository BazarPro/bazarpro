import { CalendarDays, Check, MapPin } from 'lucide-react';
import { useState, type ComponentType, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Doc } from '../../lib/api/types';
import type { Found } from '../../lib/bazaarSearch';
import { eventCategoryNames } from '../../i18n/categories';
import { formatEventPlace } from '../../shared/eventJsonLd';
import { eventFees } from '../../shared/feeGroups';
import { resolveEventFeatures } from '../../shared/eventFeatures';
import { eventPhase } from '../../shared/eventPhase';
import { whenLabel } from '../../lib/eventWhen';
import { describeRegistration } from '../participation/registrationText';
import { commissionFact } from '../../lib/sellerFees';
import { dateLocale } from '../../i18n/format';
import { cn, formatDateRangeDE, formatPrice } from '../../lib/utils';

type Category = Doc<'categories'>;

/** Day and month on the picture, as on a poster: "SA 14 MÄR" */
function DateBadge({ start }: { start: number }) {
  const date = new Date(start);
  const locale = dateLocale();
  return (
    <span className="absolute left-3 top-3 flex w-14 flex-col items-center rounded-xl bg-card/95 py-1 text-foreground shadow-md ring-1 ring-black/5 backdrop-blur-sm dark:ring-white/10">
      <span className="text-[0.65rem] font-bold uppercase tracking-wide text-primary">
        {date.toLocaleDateString(locale, { weekday: 'short' }).replace('.', '')}
      </span>
      <span className="font-display text-xl font-extrabold leading-none">{date.getDate()}</span>
      <span className="text-[0.65rem] font-semibold uppercase">
        {date.toLocaleDateString(locale, { month: 'short' }).replace('.', '')}
      </span>
    </span>
  );
}

/**
 * What the card shows differently in the app and on the marketing site (apps/site): the
 * picture (a query per picture, or a URL) and the link to the bazaar's page (the router, or
 * an address in the app). So the site needs neither the router nor the app's API client.
 */
export interface BazaarCardParts {
  Picture: ComponentType<{ event: Doc<'events'>; className: string; sizes: string }>;
  /** The title's link; it covers the whole card */
  Link: ComponentType<{
    event: Doc<'events'>;
    /** Where the way back from the bazaar leads */
    from: string;
    /** Another page of the bazaar than the public one */
    to?: string;
    className: string;
    'data-card-link': true;
    children: ReactNode;
  }>;
}

export interface BazaarCardProps {
  found: Found<Doc<'events'>>;
  /** To name what the bazaar is for: "Kinderkleidung · Spielzeug" */
  categories?: readonly Category[];
  /** Where the way back from the bazaar leads */
  from: string;
  /** Another page of the bazaar than the public one, e.g. the own one of a seller */
  to?: string;
  /** On the picture, e.g. "Angemeldet" */
  badge?: ReactNode;
  /** Instead of registration and fees: the seller's own state at a bazaar they joined */
  status?: ReactNode;
  actions?: ReactNode;
}

/** The title's link covers the whole card */
const CARD_LINK = "outline-none after:absolute after:inset-0 after:content-['']";

/**
 * A bazaar found: picture with its date, name, place and distance, and what a seller wants
 * to know at a glance. The whole card opens the bazaar; `actions` lie above it.
 */
export function BazaarCard({
  found: { event, distance },
  from,
  to,
  categories,
  badge,
  status,
  actions,
  parts: { Picture, Link },
}: BazaarCardProps & { parts: BazaarCardParts }) {
  const { t } = useTranslation('events');
  const [now] = useState(() => Date.now());
  const phase = eventPhase(event, now);
  const over = phase === 'ended';
  // Running, today or tomorrow: worth the yellow of "now"
  const soon = whenLabel(event, now, phase === 'running', { withinDays: 1, short: true });
  const kinds = eventCategoryNames(event.categories, categories) ?? [];
  const KINDS = 3;
  const kindLine = [
    ...kinds.slice(0, KINDS),
    ...(kinds.length > KINDS ? [`+${kinds.length - KINDS}`] : []),
  ].join(' · ');
  const date = formatDateRangeDE(event.startDate, event.endDate);
  // The time of a one-day bazaar stays in one piece: no "Uhr" alone on a line
  const comma = date.lastIndexOf(', ');
  const registration = describeRegistration(event, now);
  const features = resolveEventFeatures(event);
  const { intakeFee } = eventFees(event);
  const facts = [
    commissionFact(event),
    ...(intakeFee ? [t('facts.intakeFee', { fee: formatPrice(intakeFee) })] : []),
    ...(features.directSale ? [t('finder.conditions.directSale')] : []),
    // Only sellers from the region: "Nur aus PLZ 89…"
    ...(registration.region && !registration.blocked ? [registration.region] : []),
  ];
  return (
    <article
      className={cn(
        'group relative flex h-full flex-col overflow-hidden rounded-2xl border bg-card shadow-xs transition-shadow hover:border-primary/40 hover:shadow-md',
        'has-[[data-card-link]:focus-visible]:ring-[3px] has-[[data-card-link]:focus-visible]:ring-ring'
      )}
    >
      {/* Own bazaars: a flat picture, so the search below comes sooner; on phones all
          pictures are flatter, so more than one bazaar fits on the screen */}
      <div
        className={cn(
          'relative overflow-hidden bg-muted',
          status ? 'aspect-[7/2]' : 'aspect-[5/2] sm:aspect-[2/1]'
        )}
      >
        <Picture
          event={event}
          sizes="(min-width: 1024px) 400px, (min-width: 640px) 50vw, 100vw"
          className={cn(
            'size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]',
            over && 'grayscale'
          )}
        />
        <DateBadge start={event.startDate} />
        {/* Translucent badges need a ground of their own on a picture */}
        {badge && <span className="absolute right-3 top-3 flex rounded-full bg-card">{badge}</span>}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="space-y-1">
          {(soon || over || kindLine) && (
            <div className="flex min-w-0 items-center gap-2">
              {soon ? (
                <span className="shrink-0 rounded-full bg-tag px-2.5 py-0.5 text-xs font-semibold text-tag-foreground">
                  {soon}
                </span>
              ) : (
                over && (
                  <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                    {t('finder.over')}
                  </span>
                )
              )}
              {kindLine && (
                <span className="truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {kindLine}
                </span>
              )}
            </div>
          )}
          <h3 className="line-clamp-2 text-lg font-bold leading-snug" title={event.title}>
            <Link event={event} from={from} to={to} data-card-link className={CARD_LINK}>
              {event.title}
            </Link>
          </h3>
          <p className="flex items-start gap-1.5 text-sm font-medium">
            <CalendarDays className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span>
              {comma > 0 ? (
                <>
                  {date.slice(0, comma + 1)}{' '}
                  <span className="whitespace-nowrap">{date.slice(comma + 2)}</span>
                </>
              ) : (
                date
              )}
            </span>
          </p>
          <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 size-4 shrink-0" />
            {/* The town tells more here than the hall; the bazaar page has the address */}
            <span className="line-clamp-1 min-w-0">
              {event.city
                ? [event.postalCode, event.city].filter(Boolean).join(' ')
                : formatEventPlace(event)}
              {distance !== undefined && (
                <span className="font-semibold text-foreground">
                  {' · '}
                  {distance < 5
                    ? t('finder.nearby')
                    : t('finder.away', { km: Math.round(distance / 5) * 5 })}
                </span>
              )}
            </span>
          </p>
        </div>
        {status ? (
          <div>{status}</div>
        ) : (
          <div className="mt-auto flex flex-wrap gap-1.5">
            {/* With a button to join, the button tells whether one can */}
            {!over && !actions && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold',
                  registration.blocked
                    ? 'bg-muted text-muted-foreground'
                    : 'bg-success-soft text-success-soft-foreground'
                )}
              >
                {registration.blocked ?? (
                  <>
                    <Check className="size-3 shrink-0" />
                    {t(registration.applies ? 'finder.applicationOpen' : 'finder.registrationOpen')}
                  </>
                )}
              </span>
            )}
            {facts.map((fact) => (
              <span
                key={fact}
                className="rounded-full border px-2.5 py-0.5 text-xs font-medium text-muted-foreground"
              >
                {fact}
              </span>
            ))}
          </div>
        )}
        {actions && <div className="relative z-10 mt-auto flex gap-2">{actions}</div>}
      </div>
    </article>
  );
}
