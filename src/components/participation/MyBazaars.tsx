import { Search } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useMarkNoticesSeen } from '../../hooks/useMarkNoticesSeen';
import { useInstanceConfig } from '../../hooks/useInstanceConfig';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import { MyApplications } from '../applications/MyApplications';
import type { Doc, Id } from '../../lib/api/types';
import { soldSoFar } from '../../lib/soldSoFar';
import { LabelPrintDialog } from '../products/LabelPrintDialog';
import { Button } from '../ui/button';
import { CardGridSkeleton, Loading } from '../ui/loading';
import { OwnBazaarCard } from './OwnBazaarCard';

/**
 * The bazaars the seller takes part in, on their overview: news, hand-in times, items and
 * labels of each. Finding a new bazaar is a page of its own (/browse-events).
 */
export function MyBazaars() {
  const { t } = useTranslation('events');
  const { isSingle } = useInstanceConfig();
  // Only those still to come; the past ones are in the sales
  const registered = useQuery(api.events.getMyRegisteredEvents, { includePast: false }) as
    | Doc<'events'>[]
    | undefined;
  const excluded = useQuery(api.eventExclusions.getMyExcludedEvents, { includePast: false });
  const unreadMessages = useQuery(api.broadcasts.getMyUnreadMessages, {}) ?? {};
  const sales = useQuery(api.purchases.getMySales, {});
  const categories = useQuery(api.categories.getAllCategories, {});
  const myProducts = useQuery(api.products.getMyProducts);
  const [labelsFor, setLabelsFor] = useState<Id<'events'>>();
  // Being excluded from a bazaar is shown right here
  useMarkNoticesSeen('participation');

  if (registered === undefined || excluded === undefined) {
    return (
      <Loading>
        <CardGridSkeleton count={2} className="gap-5 sm:grid-cols-2 xl:grid-cols-3" />
      </Loading>
    );
  }

  const registeredIds = new Set(registered.map((event) => event._id));
  const exclusions = new Map(excluded.map(({ event, exclusion }) => [event._id, exclusion]));
  // Excluded with items handed in, they are still a seller: listed once
  const events = [
    ...registered,
    ...excluded.map(({ event }) => event).filter((event) => !registeredIds.has(event._id)),
  ].sort((a, b) => a.startDate - b.startDate);

  // Without a bazaar the roadmap above already leads to the search
  if (events.length === 0) return <MyApplications categories={categories} />;

  return (
    <>
      <section aria-labelledby="my-bazaars-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="my-bazaars-heading" className="text-lg font-semibold">
            {t('search.mine')}{' '}
            <span aria-hidden="true" className="font-normal text-muted-foreground">
              ({events.length})
            </span>
          </h2>
          {!isSingle && (
            <Button asChild variant="ghost" size="sm" className="gap-1.5 text-primary">
              <Link to="/browse-events">
                <Search className="size-4" />
                {t('search.findNew')}
              </Link>
            </Button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {events.map((event) => (
            <OwnBazaarCard
              key={event._id}
              event={event}
              exclusion={exclusions.get(event._id)}
              unreadMessages={unreadMessages[event._id]?.count}
              soFar={soldSoFar(sales, event._id)}
              onPrintLabels={(bazaar) => setLabelsFor(bazaar._id)}
              categories={categories}
              from="/"
            />
          ))}
        </div>
        {myProducts && (
          <LabelPrintDialog
            open={labelsFor !== undefined}
            onOpenChange={(open) => !open && setLabelsFor(undefined)}
            events={registered}
            products={myProducts}
            eventId={labelsFor}
          />
        )}
      </section>
      <MyApplications categories={categories} />
    </>
  );
}
