import { formatEventPlace } from '../../../../shared/eventJsonLd';
import { useFormContext } from 'react-hook-form';
import { itemRegistrationText } from '../../../../components/participation/itemRegistrationText';
import { useItemPlaces } from '../../../../hooks/useItemPlaces';
import { useNowPassing } from '../../../../hooks/useNowPassing';
import {
  getItemRegistrationState,
  itemRegistrationClosesAt,
} from '../../../../shared/eventFeatures';
import { Label } from '../../../../components/ui/label';
import { Checkbox } from '../../../../components/ui/checkbox';
import { useOptionalQuery, useQuery } from '../../../../lib/api/react';
import { api } from '../../../../lib/api/functions';
import { cn, formatDateRangeDE } from '../../../../lib/utils';
import type { Doc } from '../../../../lib/api/types';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '../../../../components/ui/button';
import { Notice } from '../../../../components/ui/notice';
import { Loading } from '../../../../components/ui/loading';
import { Skeleton } from '../../../../components/ui/skeleton';
import { ItemStatusBadge } from '../../../../components/products/ItemStatusBadge';
import type { ItemStatus } from '../../../../shared/constants';

interface MyProductSelectEventsProps {
  selectedEvents?: string[];
  onEventsChange?: (events: string[]) => void;
  hideDisclaimer?: boolean;
  description?: string;
  /** Bazaars the item is announced for already: they can be ticked again after the deadline */
  announcedEvents?: readonly string[];
  /** State of the item at its bazaars: beyond "announced" the team decides, not the seller */
  statusAt?: ReadonlyMap<string, ItemStatus>;
  /** Categories of the items that would be new at the bazaar; default: the item of the form */
  newCategoriesAt?: (eventId: string) => string[];
}

/** What is left of the seller's limits at a chosen bazaar (#426), with these items there. */
function OwnPlaces({ eventId, added }: { eventId: string; added: string[] }) {
  const { places, text } = useItemPlaces(eventId, added);
  if (places.length === 0) return null;
  return (
    <ul className="mt-1 text-xs text-muted-foreground" aria-live="polite">
      {places.map((place) => (
        <li
          key={place.categoryId ?? 'total'}
          className={cn(place.left < 0 && 'font-medium text-destructive')}
        >
          {text(place)}
        </li>
      ))}
    </ul>
  );
}

/** Why there is no bazaar to choose: an application still running, or none joined (#486). */
function NoBazaar() {
  const { t } = useTranslation('seller');
  const applications = useOptionalQuery(api.eventApplications.getMyApplications, {});
  const running = applications?.find(({ status }) => status !== 'declined');
  return (
    <Notice
      title={t(running ? 'form.applicationRuns' : 'form.noBazaar')}
      action={
        !running && (
          <Button asChild variant="outline" size="sm">
            <Link to="/browse-events">{t('form.findBazaar')}</Link>
          </Button>
        )
      }
    >
      {running
        ? t('form.applicationRunsText', { event: running.event.title })
        : t('form.noBazaarText')}
    </Notice>
  );
}

export function MyProductSelectEvents({
  selectedEvents: propSelectedEvents,
  onEventsChange,
  hideDisclaimer = false,
  description,
  announcedEvents = [],
  statusAt,
  newCategoriesAt,
}: MyProductSelectEventsProps) {
  const { t } = useTranslation('seller');
  const formContext = useFormContext(); // Optional context

  const getSelectedEvents = () => {
    if (propSelectedEvents !== undefined) return propSelectedEvents;
    if (formContext) return (formContext.watch('eventIds') as string[]) || [];
    return [];
  };

  const updateEvents = (newEvents: string[]) => {
    if (onEventsChange) {
      onEventsChange(newEvents);
    } else if (formContext) {
      // Ticked off and on again is no change, whatever the order
      const saved = (formContext.formState.defaultValues?.eventIds ?? []) as string[];
      const same = saved.length === newEvents.length && saved.every((id) => newEvents.includes(id));
      formContext.setValue('eventIds', same ? saved : newEvents, { shouldDirty: true });
    }
  };

  const selectedEvents: string[] = getSelectedEvents();
  const formCategory = formContext?.watch('categoryId') as string | undefined;
  const added = (eventId: string) =>
    newCategoriesAt?.(eventId) ??
    (formCategory && !announcedEvents.includes(eventId) ? [formCategory] : []);
  const allMyEvents = useQuery(api.events.getMyRegisteredEvents, { includePast: true });

  const now = useNowPassing((allMyEvents ?? []).map(itemRegistrationClosesAt));
  // After the deadline for items (#331) nothing new; taking an item off still works
  const canAdd = (event: Doc<'events'>) =>
    event.endDate >= now &&
    (getItemRegistrationState(event, now).open || announcedEvents.includes(event._id));
  const events = allMyEvents?.filter((e: Doc<'events'>) => {
    // If it's selected, keep it (so we don't accidentally remove it from past events in edit mode)
    // but only allow selecting NEW events that are in the future
    return e.endDate >= now || selectedEvents.includes(e._id);
  });

  const isDecided = (eventId: string) => (statusAt?.get(eventId) ?? 'announced') !== 'announced';

  const toggleEvent = (eventId: string) => {
    if (isDecided(eventId)) return;
    const event = allMyEvents?.find((e) => e._id === eventId);
    if (event && !canAdd(event) && !selectedEvents.includes(eventId)) {
      return;
    }

    const current = selectedEvents.includes(eventId)
      ? selectedEvents.filter((id) => id !== eventId)
      : [...selectedEvents, eventId];
    updateEvents(current);
  };

  if (!allMyEvents) {
    return (
      <Loading className="space-y-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </Loading>
    );
  }

  return (
    <div className="space-y-3">
      <div className="px-1">
        <Label>{t('form.events')}</Label>
        {!!events?.length && (
          <p className="text-sm text-muted-foreground mt-1">
            {description ?? t('form.eventsHint')}
          </p>
        )}
      </div>

      {events?.length === 0 && <NoBazaar />}

      <div className="space-y-2 empty:hidden">
        {events?.map((event: Doc<'events'>) => {
          const isPast = event.endDate < now;
          const decided = isDecided(event._id);
          const locked = decided || (!canAdd(event) && !selectedEvents.includes(event._id));
          return (
            <label
              key={event._id}
              className={`flex items-start gap-3 rounded-lg border border-border/50 bg-background/60 px-3 py-2 ${isPast ? 'opacity-60 grayscale-[0.5]' : locked ? '' : 'hover:bg-muted/40 cursor-pointer'}`}
            >
              <Checkbox
                checked={selectedEvents.includes(event._id)}
                onCheckedChange={() => toggleEvent(event._id)}
                disabled={locked}
              />
              <div className="flex-1">
                <div
                  className={cn(
                    'flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium',
                    locked && 'text-muted-foreground'
                  )}
                >
                  {event.title} {isPast && t('form.ended')}
                  {decided && <ItemStatusBadge status={statusAt?.get(event._id)} />}
                </div>
                <div className="text-xs text-muted-foreground">
                  {formatDateRangeDE(event.startDate, event.endDate)} · {formatEventPlace(event)}
                </div>
                {!isPast && !decided && (
                  <div className="text-xs text-muted-foreground">
                    {itemRegistrationText(event, now)}
                  </div>
                )}
                {!isPast && !decided && selectedEvents.includes(event._id) && (
                  <OwnPlaces eventId={event._id} added={added(event._id)} />
                )}
              </div>
            </label>
          );
        })}
      </div>

      {selectedEvents.length === 0 && !hideDisclaimer && !!events?.length && (
        <p className="text-xs text-muted-foreground italic px-1">{t('form.eventsLater')}</p>
      )}
    </div>
  );
}
