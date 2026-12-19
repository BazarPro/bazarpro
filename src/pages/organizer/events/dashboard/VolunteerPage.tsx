import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { EventNotFound } from '../../../../components/events/EventNotFound';
import { VolunteerPlanner } from '../../../../components/helpers/VolunteerPlanner';
import { PageSkeleton } from '../../../../components/ui/loading';
import { PageHeader } from '../../../../components/ui/page-header';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import type { Id } from '../../../../lib/api/types';

export function VolunteerPage() {
  const { t } = useTranslation(['events', 'organizer']);
  const eventId = useParams().eventId as Id<'events'>;
  const { isLoading, canLead } = useEventAccess(eventId);
  const event = useQuery(api.events.getEvent, canLead ? { id: eventId } : 'skip');
  const vendors = useQuery(api.eventRoles.getVendorsForEvent, canLead ? { eventId } : 'skip');
  if (isLoading) return <PageSkeleton />;
  if (!canLead) return <div className="p-8 text-center">{t('organizer:sellers.noAccess')}</div>;
  if (event === null) return <EventNotFound />;
  if (!event || !vendors) return <PageSkeleton />;
  return (
    <div className="page-narrow space-y-5 pb-20">
      <PageHeader title={t('volunteers.title')} description={event.title} />
      <VolunteerPlanner key={eventId} event={event} vendors={vendors} />
    </div>
  );
}
