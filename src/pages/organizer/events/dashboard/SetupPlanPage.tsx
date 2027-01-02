import { useMemo, useState } from 'react';
import { Boxes, Printer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { EventNotFound } from '../../../../components/events/EventNotFound';
import { PrintDialog, type Print } from '../../../../components/print/PrintDialog';
import { Button } from '../../../../components/ui/button';
import { EmptyState } from '../../../../components/ui/empty-state';
import { InfoTip } from '../../../../components/ui/info-tip';
import { PageSkeleton } from '../../../../components/ui/loading';
import { PageHeader } from '../../../../components/ui/page-header';
import { Tabs, TabsList, TabsTrigger } from '../../../../components/ui/tabs';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { categoryName } from '../../../../i18n/categories';
import { dateLocale } from '../../../../i18n/format';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import type { Id } from '../../../../lib/api/types';
import {
  SETUP_MODES,
  setupFilterParams,
  setupPlan,
  type SetupCategory,
  type SetupMode,
} from '../../../../lib/setupCounts';
import { cn } from '../../../../lib/utils';

/**
 * How many items of each size and category there are, to plan tables and clothes rails
 * (#424). Every number leads to the items behind it.
 */
export function SetupPlanPage() {
  const { t } = useTranslation('organizer');
  const eventId = useParams().eventId as Id<'events'>;
  const [params, setParams] = useSearchParams();
  const mode: SetupMode = params.get('count') === 'accepted' ? 'accepted' : 'registered';
  const { isLoading, canManage } = useEventAccess(eventId);
  const event = useQuery(api.events.getEvent, canManage ? { id: eventId } : 'skip');
  const counts = useQuery(api.eventProducts.getSetupCounts, canManage ? { eventId } : 'skip');
  const categories = useQuery(api.categories.getAllCategories);
  // The time belongs to the numbers: a new one whenever they change
  const at = useMemo(() => (counts ? new Date() : undefined), [counts]);

  const [printing, setPrinting] = useState<Print | null>(null);

  if (isLoading) return <PageSkeleton />;
  if (!canManage) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;
  if (event === null) return <EventNotFound />;
  if (!event || !counts || !categories || !at) return <PageSkeleton />;

  const plans = {
    registered: setupPlan(counts, 'registered', categories),
    accepted: setupPlan(counts, 'accepted', categories),
  };
  const plan = plans[mode];
  const print = () =>
    setPrinting({
      title: t('setupPlan.pdfTitle'),
      load: async () => {
        // jsPDF is large and only needed here
        const { setupPlanFile } = await import('../../../../lib/setupPlanPdf');
        return setupPlanFile({ title: event.title, mode, at, ...plan });
      },
    });

  return (
    <div className="page-wide space-y-6">
      <PageHeader
        trail={[
          { label: t('menu.products', { ns: 'common' }), to: `/events/view/${eventId}/products` },
        ]}
        title={t('setupPlan.title')}
        description={t('setupPlan.text')}
        actions={
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button disabled={plan.total === 0} onClick={print}>
              <Printer className="size-4" aria-hidden />
              {t('setupPlan.print')}
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-1 max-sm:w-full">
          <Tabs
            value={mode}
            onValueChange={(next) =>
              setParams(next === 'registered' ? {} : { count: next }, { replace: true })
            }
            className="max-sm:flex-1"
          >
            <TabsList className="max-sm:w-full" aria-label={t('setupPlan.mode')}>
              {SETUP_MODES.map((value) => (
                <TabsTrigger key={value} value={value} className="px-3">
                  {t(`setupPlan.modes.${value}`)}
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {plans[value].total}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <InfoTip>{t('setupPlan.modeHint')}</InfoTip>
        </div>
        <p className="text-sm text-muted-foreground">
          {t('setupPlan.asOf', {
            time: at.toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }),
          })}
        </p>
      </div>

      {plan.total === 0 ? (
        <EmptyState
          icon={Boxes}
          title={t(mode === 'accepted' ? 'setupPlan.noneAccepted' : 'setupPlan.none')}
        />
      ) : (
        <div className="space-y-4">
          {plan.categories.map((entry) => (
            <section
              key={entry.category._id}
              aria-labelledby={`setup-${entry.category._id}`}
              className="rounded-xl border bg-card shadow-xs"
            >
              <Heading entry={entry} eventId={eventId} mode={mode} main />
              <Sizes entry={entry} eventId={eventId} mode={mode} />
              {entry.children.map((child) => (
                <div key={child.category._id} className="border-t">
                  <Heading entry={child} eventId={eventId} mode={mode} />
                  <Sizes entry={child} eventId={eventId} mode={mode} />
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
      <PrintDialog print={printing} onClose={() => setPrinting(null)} />
    </div>
  );
}

interface PartProps {
  entry: SetupCategory;
  eventId: string;
  mode: SetupMode;
}

const hasSizes = (entry: SetupCategory) => entry.sizes.length > 0 || entry.withoutSize > 0;

/** The category with its sum, which opens its items. */
function Heading({ entry, eventId, mode, main = false }: PartProps & { main?: boolean }) {
  const { t } = useTranslation('organizer');
  const Title = main ? 'h2' : 'h3';
  const name = categoryName(entry.category);
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-3 px-4 pt-3',
        hasSizes(entry) ? 'pb-1' : 'pb-3'
      )}
    >
      <Title
        id={main ? `setup-${entry.category._id}` : undefined}
        className={main ? 'text-base font-semibold' : 'text-sm font-medium'}
      >
        {name}
      </Title>
      <Link
        to={itemsLink(eventId, mode, entry.category._id)}
        aria-label={t('setupPlan.categoryLink', { category: name, count: entry.total })}
        className="shrink-0 rounded text-sm font-medium tabular-nums text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t('setupPlan.items', { count: entry.total })}
      </Link>
    </div>
  );
}

/** One tile per size with its number of items; those without a size at the end. */
function Sizes({ entry, eventId, mode }: PartProps) {
  const { t } = useTranslation('organizer');
  if (!hasSizes(entry)) return null;
  const category = categoryName(entry.category);
  const tile =
    'flex h-full min-w-14 flex-col items-center rounded-lg border px-2.5 py-1.5 leading-tight hover:border-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  return (
    <ul className="flex flex-wrap gap-2 px-4 pb-4 pt-1">
      {entry.sizes.map(({ size, count }) => (
        <li key={size}>
          <Link
            to={itemsLink(eventId, mode, entry.category._id, size)}
            aria-label={t('setupPlan.sizeLink', { category, size, count })}
            className={tile}
          >
            <span className="text-xs text-muted-foreground">{size}</span>
            <span className="text-base font-semibold tabular-nums">{count}</span>
          </Link>
        </li>
      ))}
      {entry.withoutSize > 0 && (
        <li>
          <Link
            to={itemsLink(eventId, mode, entry.category._id, '')}
            aria-label={t('setupPlan.withoutSizeLink', { category, count: entry.withoutSize })}
            className={`${tile} border-dashed`}
          >
            <span className="text-xs text-muted-foreground">{t('setupPlan.withoutSize')}</span>
            <span className="text-base font-semibold tabular-nums">{entry.withoutSize}</span>
          </Link>
        </li>
      )}
    </ul>
  );
}

const itemsLink = (eventId: string, mode: SetupMode, categoryId: string, size?: string) =>
  `/events/view/${eventId}/products?${setupFilterParams({ mode, categoryId, size })}`;
