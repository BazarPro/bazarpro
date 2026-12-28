import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { EventNotFound } from '../../../../components/events/EventNotFound';
import { PageSkeleton } from '../../../../components/ui/loading';
import { PageHeader } from '../../../../components/ui/page-header';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { useNowPassing } from '../../../../hooks/useNowPassing';
import { api } from '../../../../lib/api/functions';
import { useOptionalQuery, useQuery } from '../../../../lib/api/react';
import type { Id } from '../../../../lib/api/types';
import { formatPrice } from '../../../../lib/utils';
import { CashiersCard } from './components/CashiersCard';
import { ComparisonCard } from './components/ComparisonCard';
import { HalfHourBars } from './components/HalfHourBars';
import { useEventMoment } from '../../../../hooks/useEventMoment';
import { ProvisionalBadge } from './components/ProvisionalBadge';
import { useProvisional } from './components/useProvisional';

/** What is sold right now: the takings, when they came, at which register, against last time */
export function LivePage() {
  const { t } = useTranslation('organizer');
  const { t: tErrors } = useTranslation('errors');
  const eventId = useParams().eventId as Id<'events'>;
  const { isLoading, can } = useEventAccess(eventId);
  const may = can('cashSummary');
  const event = useQuery(api.events.getEvent, { id: eventId });
  const timeline = useQuery(api.insights.getTimeline, may ? { eventId } : 'skip');
  const cashiers = useQuery(api.insights.getCashiers, may ? { eventId } : 'skip');
  const registers = useOptionalQuery(api.cashRegisters.getSummary, may ? { eventId } : 'skip');
  const now = useNowPassing([event?.startDate, event?.endDate]);
  const moment = useEventMoment(event ?? { startDate: 0, endDate: 0 }, now);
  const { reasons } = useProvisional(
    eventId,
    cashiers?.openConflicts ?? 0,
    api.insights.getTimeline
  );

  if (isLoading) return <PageSkeleton />;
  if (event === null) return <EventNotFound />;
  if (!may) return <div className="p-8 text-center">{tErrors('helper.cashSummary')}</div>;
  if (!event || !timeline) return <PageSkeleton />;

  const revenue = timeline.reduce((sum, slot) => sum + slot.revenue, 0);
  const items = timeline.reduce((sum, slot) => sum + slot.items, 0);
  const named = registers?.registers ?? [];

  return (
    <div className="page-wide space-y-8 pb-10">
      <PageHeader back={`/events/view/${eventId}`} title={t('live.title')} description={moment} />
      <section
        aria-label={t('comparison.revenue')}
        className="@container"
        data-testid="live-revenue"
      >
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {t(now > event.endDate ? 'comparison.revenue' : 'live.untilNow')}{' '}
          <ProvisionalBadge reasons={reasons} />
        </p>
        <p className="whitespace-nowrap font-display text-[min(4rem,14cqw)] font-extrabold leading-tight tabular-nums">
          {formatPrice(revenue)} €
        </p>
        <p className="text-muted-foreground">
          {items > 0 ? t('band.soldItems', { count: items }) : t('cashiers.none')}
        </p>
      </section>
      {timeline.length > 0 && <HalfHourBars timeline={timeline} over={now > event.endDate} />}
      {named.length > 0 && (
        <section aria-labelledby="live-registers">
          <h2 id="live-registers" className="mb-2 text-xl font-extrabold">
            {t('registers.title')}
          </h2>
          <ul className="divide-y border-y">
            {named.map((register) => {
              const [last] = register.shifts;
              return (
                <li key={register._id} className="flex items-center justify-between gap-4 py-3">
                  <span className="min-w-0">
                    <span className="block font-semibold wrap-anywhere">{register.name}</span>
                    <span className="block text-sm text-muted-foreground">
                      {[
                        last && last.endedAt === undefined && last.name,
                        t('cashiers.purchases', { count: register.purchases }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block text-lg font-bold">
                      {formatPrice(register.cash + register.card)} €
                    </span>
                    {register.card > 0.005 && (
                      <span className="block text-xs text-muted-foreground">
                        {t('cashiers.card', { amount: formatPrice(register.card) })}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <CashiersCard eventId={eventId} />
      <ComparisonCard eventId={eventId} startDate={event.startDate} />
    </div>
  );
}
