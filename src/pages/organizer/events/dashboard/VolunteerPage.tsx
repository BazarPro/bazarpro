import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { EventNotFound } from '../../../../components/events/EventNotFound';
import { HelpersWithoutPlan } from '../../../../components/helpers/HelpersWithoutPlan';
import { VolunteerPlanner } from '../../../../components/helpers/VolunteerPlanner';
import { PageSkeleton } from '../../../../components/ui/loading';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import type { Id } from '../../../../lib/api/types';

export function VolunteerPage() {
  const { t } = useTranslation('organizer');
  const eventId = useParams().eventId as Id<'events'>;
  const { isLoading, canLead } = useEventAccess(eventId);
  const event = useQuery(api.events.getEvent, canLead ? { id: eventId } : 'skip');
  const vendors = useQuery(api.eventRoles.getVendorsForEvent, canLead ? { eventId } : 'skip');
  if (isLoading) return <PageSkeleton />;
  if (!canLead) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;
  if (event === null) return <EventNotFound />;
  if (!event || !vendors) return <PageSkeleton />;
  if (!event.features?.volunteerPlan) {
    return <HelpersWithoutPlan key={eventId} event={event} vendors={vendors} />;
  }
  return <VolunteerPlanner key={eventId} event={event} vendors={vendors} />;
}
