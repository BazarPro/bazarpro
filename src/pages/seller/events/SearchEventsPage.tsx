import { useOptionalQuery, useQuery } from '../../../lib/api/react';
import { STATUS_LOOK } from '../../../components/applications/applicationStatus';
import { api } from '../../../lib/api/functions';

import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { CardGridSkeleton, Loading } from '../../../components/ui/loading';
import { ArrowRight, Ban, Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Doc, Id } from '../../../lib/api/types';
import { useState } from 'react';
import {
  BazaarFinderHero,
  BazaarResultsHeading,
  BazaarSearchEmpty,
  BazaarsWithoutPlace,
} from '../../../components/events/BazaarSearch';
import { BazaarRow } from '../../../components/events/BazaarRow';
import {
  BazaarDisplaySwitch,
  BazaarResultsView,
} from '../../../components/events/BazaarResultsView';
import { BazaarAlertButton } from '../../../components/events/BazaarAlertButton';
import { useBazaarSearch } from '../../../hooks/useBazaarSearch';
import { lazyDialog } from '../../../lib/lazyPage';
import { PostRegistrationSuccessDialog } from '../../../components/events/PostRegistrationSuccessDialog';
import { useTranslation } from 'react-i18next';
import { describeRegistration } from '../../../components/participation/registrationText';
import { isEventOver } from '../../../shared/eventPhase';

// With the profile form and its validation: only for those who register
const EventRegistrationDialog = lazyDialog(
  () => import('../../../components/events/EventRegistrationDialog'),
  'EventRegistrationDialog'
);

/**
 * "Basare finden" for signed-in sellers: the same search as for visitors (/bazaars), with
 * joining. The own bazaars stay in the results, marked; they are managed on the overview.
 */
export function SearchEventsPage() {
  const { t } = useTranslation('events');
  const allEvents = useQuery(api.events.get, { includePast: true }) as Doc<'events'>[] | undefined;
  const categories = useQuery(api.categories.getAllCategories, {});
  const search = useBazaarSearch(allEvents, categories);
  const registeredEvents = useQuery(api.events.getMyRegisteredEvents, { includePast: true }) as
    | Doc<'events'>[]
    | undefined;
  const excludedEvents = useQuery(api.eventExclusions.getMyExcludedEvents, { includePast: true });
  // Applied at, without a place so far
  const applications = useOptionalQuery(api.eventApplications.getMyApplications, {});

  const [selectedEvent, setSelectedEvent] = useState<{
    id: Id<'events'>;
    title: string;
    hasAccessCode: boolean;
    conditions: Doc<'events'>;
  } | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSuccessDialogOpen, setIsSuccessDialogOpen] = useState(false);

  const handleJoinClick = (event: Doc<'events'>) => {
    setSelectedEvent({
      id: event._id,
      title: event.title,
      hasAccessCode: !!event.accessCode,
      conditions: event,
    });
    setIsDialogOpen(true);
  };

  const from = `/browse-events${window.location.search}`;
  const now = Date.now();
  const registered = new Set(registeredEvents?.map((event) => event._id));
  const excluded = new Set(excludedEvents?.map(({ event }) => event._id));
  const applied = new Map(applications?.map(({ event, status }) => [event._id, status]));
  const results =
    registeredEvents === undefined || excludedEvents === undefined ? undefined : search.results;

  return (
    <div className="page-wide space-y-6">
      <BazaarFinderHero search={search} categories={categories} inApp>
        <BazaarDisplaySwitch search={search} />
      </BazaarFinderHero>

      <section
        aria-labelledby="bazaar-results"
        className="space-y-4"
        data-onboarding-id="events-search-main"
      >
        {results === undefined ? (
          <Loading>
            <CardGridSkeleton count={3} className="gap-5 sm:grid-cols-2 xl:grid-cols-3" />
          </Loading>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <BazaarResultsHeading search={search} id="bazaar-results" />
              {results.length > 0 && <BazaarAlertButton search={search} />}
            </div>
            {results.length > 0 ? (
              <BazaarResultsView search={search} from={from}>
                <ul className="divide-y border-y">
                  {results.map((result, index) => {
                    const { event } = result;
                    const isExcluded = excluded.has(event._id);
                    const isMine = registered.has(event._id);
                    const application = isMine ? undefined : applied.get(event._id);
                    const { blocked: closed, applies } = describeRegistration(event, now);
                    const StatusIcon = application && STATUS_LOOK[application].icon;
                    return (
                      <li
                        key={event._id}
                        data-onboarding-id={index === 0 ? 'events-search-first-card' : undefined}
                      >
                        <BazaarRow
                          found={result}
                          categories={categories}
                          from={from}
                          badge={
                            isExcluded ? (
                              <Badge variant="danger">
                                <Ban /> {t('search.excluded')}
                              </Badge>
                            ) : isMine ? (
                              <Badge variant="success">
                                <Check /> {t('search.registered')}
                              </Badge>
                            ) : application && StatusIcon ? (
                              <Badge variant={STATUS_LOOK[application].badge}>
                                <StatusIcon /> {t(`application.badge.${application}`)}
                              </Badge>
                            ) : undefined
                          }
                          actions={
                            isMine || isExcluded || application ? (
                              // Items, labels and leaving are on the overview; quieter than joining
                              <Button
                                asChild
                                variant="ghost"
                                className="h-auto min-h-10 whitespace-normal text-primary max-sm:flex-1 dark:text-foreground"
                              >
                                <Link to="/">
                                  {t('search.toOverview')}
                                  <ArrowRight className="size-4" />
                                </Link>
                              </Button>
                            ) : (
                              !isEventOver(event, now) && (
                                // Outlined: the yellow one is the search
                                <Button
                                  variant="outline"
                                  // "Anmeldung ab …" wraps with large text, not cut off by the card
                                  className="h-auto min-h-10 whitespace-normal max-sm:flex-1 sm:max-w-44"
                                  disabled={!!closed}
                                  onClick={() => handleJoinClick(event)}
                                >
                                  {closed ?? t(applies ? 'application.apply' : 'search.join')}
                                </Button>
                              )
                            )
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
              </BazaarResultsView>
            ) : (
              <BazaarSearchEmpty search={search} alert={<BazaarAlertButton search={search} />} />
            )}
            <BazaarsWithoutPlace search={search} />
          </>
        )}
      </section>

      {selectedEvent && (
        <EventRegistrationDialog
          open={isDialogOpen}
          onOpenChange={setIsDialogOpen}
          eventId={selectedEvent.id}
          eventTitle={selectedEvent.title}
          hasAccessCode={selectedEvent.hasAccessCode}
          conditions={selectedEvent.conditions}
          onSuccess={() => setIsSuccessDialogOpen(true)}
        />
      )}

      {selectedEvent && (
        <PostRegistrationSuccessDialog
          open={isSuccessDialogOpen}
          onOpenChange={setIsSuccessDialogOpen}
          eventTitle={selectedEvent.title}
          eventId={selectedEvent.id}
        />
      )}
    </div>
  );
}
