import { Scale } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../components/ui/card';
import { InfoTip } from '../../../../../components/ui/info-tip';
import { NativeSelect } from '../../../../../components/ui/native-select';
import { Notice } from '../../../../../components/ui/notice';
import { Skeleton } from '../../../../../components/ui/skeleton';
import { dateLocale } from '../../../../../i18n/format';
import { api } from '../../../../../lib/api/functions';
import { useQuery } from '../../../../../lib/api/react';
import type { ComparedEvent, Id, SalesComparison } from '../../../../../lib/api/types';
import { comparisonNotes, minutesSince, percentChange } from '../../../../../lib/comparison';
import { formatDateDEShort, formatPrice } from '../../../../../lib/utils';
import { cn } from '../../../../../lib/utils';
import { ProvisionalBadge } from './ProvisionalBadge';
import { formatMoment, useProvisional } from './useProvisional';

const COMPARE_HASH = '#compare';

/**
 * The sales so far next to those of an earlier bazaar, the same time after its start; once
 * the bazaar is over, both final figures (#448). Shows only once there is something to
 * compare: the sale has begun and there is an earlier bazaar.
 */
export function ComparisonCard({
  eventId,
  startDate,
}: {
  eventId: Id<'events'>;
  startDate: number;
}) {
  const { t } = useTranslation('organizer');
  const now = useEveryMinute();
  const started = startDate <= now;
  const earlier = useQuery(api.insights.getEarlierEvents, started ? { eventId } : 'skip');
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  // From the overview's shortcut: down to this card once it is there
  const [card, setCard] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (hash === COMPARE_HASH) card?.scrollIntoView({ block: 'start' });
  }, [hash, card]);

  if (!earlier?.length) return null;
  // The latest one unless another is chosen; the choice stays in the address
  const chosen = earlier.find((event) => event._id === params.get('compare')) ?? earlier[0];
  return (
    <Card id="compare" ref={setCard} className="scroll-mt-20" data-testid="comparison">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Scale className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          <span>{t('comparison.title')}</span>
          <InfoTip>{t('comparison.info')}</InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <NativeSelect
          aria-label={t('comparison.choose')}
          className="sm:max-w-md"
          value={chosen._id}
          onChange={(event) =>
            setParams(
              (previous) => {
                const next = new URLSearchParams(previous);
                next.set('compare', event.target.value);
                return next;
              },
              { replace: true, preventScrollReset: true }
            )
          }
        >
          {earlier.map((event) => (
            <option key={event._id} value={event._id}>
              {event.title} · {formatDateDEShort(event.startDate)}
            </option>
          ))}
        </NativeSelect>
        <Comparison
          key={chosen._id}
          eventId={eventId}
          earlierEventId={chosen._id}
          minute={minutesSince(startDate, now)}
        />
      </CardContent>
    </Card>
  );
}

function useEveryMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function Comparison({
  eventId,
  earlierEventId,
  minute,
}: {
  eventId: Id<'events'>;
  earlierEventId: Id<'events'>;
  minute: number;
}) {
  const { t } = useTranslation('organizer');
  const args = { eventId, earlierEventId, minute };
  const answer = useQuery(api.insights.compare, args);
  // The last minute stays until the next one is there
  const [shown, setShown] = useState<SalesComparison>();
  if (answer && answer !== shown) setShown(answer);
  const { reasons } = useProvisional(
    eventId,
    shown?.openConflicts ?? 0,
    api.insights.compare,
    args
  );
  if (!shown) return <Skeleton className="h-48 w-full" />;

  const { asOf, current, earlier, earlierFinal } = shown;
  const notes = comparisonNotes(shown);
  const duration = (ms: number) => {
    const minutes = Math.floor(ms / 60_000);
    if (minutes < 120) return t('comparison.minutes', { count: minutes });
    const hours = t('comparison.hours', { count: Math.floor(minutes / 60) });
    const rest = minutes % 60;
    return rest === 0
      ? hours
      : t('comparison.hoursAndMinutes', {
          hours,
          minutes: t('comparison.minutes', { count: rest }),
        });
  };
  const texts = notes.map((note) =>
    t(`comparison.notes.${note}`, {
      current: duration(current.endDate - current.startDate),
      earlier: duration(earlier.endDate - earlier.startDate),
    })
  );
  const running = current.until !== undefined;
  if (notes.includes('noSales')) return <Notice>{texts[0]}</Notice>;

  const euro = (value: number) => `${formatPrice(value)} €`;
  const count = (value: number) => value.toLocaleString(dateLocale());
  const knowsPurchases = !notes.includes('purchasesUnknown');
  const metrics = [
    { id: 'revenue', format: euro, known: true },
    { id: 'items', format: count, known: true },
    { id: 'purchases', format: count, known: knowsPurchases },
  ] as const;

  return (
    <div className="space-y-5" aria-live="off">
      <div className="space-y-1 text-sm text-muted-foreground">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {running
            ? t('comparison.untilRunning', {
                duration: duration(asOf - current.startDate),
                time: formatMoment(asOf),
              })
            : t('comparison.final', { time: formatMoment(asOf) })}
          <ProvisionalBadge reasons={reasons} />
        </p>
        <Legend event={current} name={t('comparison.today')} bar="bg-primary" />
        <Legend event={earlier} name={t('comparison.then')} bar="bg-muted-foreground/50" />
      </div>
      <dl className="grid gap-5 md:grid-cols-3 md:gap-8">
        {metrics.map(({ id, format, known }) => {
          const [now, then] = [current.sales[id], earlier.sales[id]];
          const top = Math.max(now, then);
          const change = known ? percentChange(now, then) : undefined;
          return (
            <div key={id} className="min-w-0" data-testid={`compare-${id}`}>
              <dt className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="font-medium">{t(`comparison.${id}`)}</span>
                {change !== undefined && (
                  <span className="text-sm tabular-nums text-muted-foreground">
                    {change === 0
                      ? t('comparison.same')
                      : t(change > 0 ? 'comparison.more' : 'comparison.less', {
                          percent: Math.abs(change),
                        })}
                  </span>
                )}
              </dt>
              <Bar
                name={t('comparison.today')}
                text={
                  known || !current.sales.unassignedItems ? format(now) : t('comparison.unknown')
                }
                share={known && top > 0 ? now / top : 0}
                className="bg-primary"
                strong
              />
              <Bar
                name={t('comparison.then')}
                text={
                  known || !earlier.sales.unassignedItems ? format(then) : t('comparison.unknown')
                }
                share={known && top > 0 ? then / top : 0}
                className="bg-muted-foreground/50"
              />
            </div>
          );
        })}
      </dl>
      {earlierFinal && !notes.includes('earlierOver') && (
        <p className="text-sm text-muted-foreground">
          {t('comparison.finalThen', {
            revenue: formatPrice(earlierFinal.revenue),
            count: earlierFinal.items,
          })}
        </p>
      )}
      {texts.length > 0 && (
        <Notice>
          {texts.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </Notice>
      )}
    </div>
  );
}

/** Which bar is which bazaar, and what time of it counts */
function Legend({ event, name, bar }: { event: ComparedEvent; name: string; bar: string }) {
  const { t } = useTranslation('organizer');
  return (
    <p className="flex items-baseline gap-2">
      <span aria-hidden className={cn('size-2.5 shrink-0 rounded-sm', bar)} />
      <span>
        <span className="font-medium text-foreground">{name}</span> ·{' '}
        {t('comparison.period', {
          date: formatDateDEShort(event.startDate),
          from: time(event.startDate),
          to: moment(event.until ?? event.endDate, event.startDate),
        })}
      </span>
    </p>
  );
}

const time = (timestamp: number) =>
  new Date(timestamp).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

/** The time, with the day when it is another one than the start's */
const moment = (timestamp: number, start: number) =>
  new Date(timestamp).toDateString() === new Date(start).toDateString()
    ? time(timestamp)
    : `${formatDateDEShort(timestamp)}, ${time(timestamp)}`;

function Bar({
  name,
  text,
  share,
  className,
  strong,
}: {
  name: string;
  text: string;
  /** Of the larger of the two values, 0–1 */
  share: number;
  className: string;
  strong?: boolean;
}) {
  return (
    <dd className="flex items-center gap-2 py-0.5">
      <span className="sr-only">{name}: </span>
      <span aria-hidden className="h-3 min-w-0 flex-1">
        <span
          className={cn('block h-full rounded-r-[4px]', className)}
          // Nothing sold: no bar, but a hairline where it would begin
          style={{ width: `max(2px, ${share * 100}%)` }}
        />
      </span>
      <span
        className={cn(
          'min-w-20 whitespace-nowrap text-right tabular-nums',
          strong ? 'font-semibold' : 'text-muted-foreground'
        )}
      >
        {text}
      </span>
    </dd>
  );
}
