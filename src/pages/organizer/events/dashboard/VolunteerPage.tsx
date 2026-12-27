import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { EventNotFound } from '../../../../components/events/EventNotFound';
import { VolunteerPlanner } from '../../../../components/helpers/VolunteerPlanner';
import { Button } from '../../../../components/ui/button';
import { PageHeader } from '../../../../components/ui/page-header';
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
    return (
      <div className="page-wide space-y-6">
        <PageHeader back={`/events/view/${eventId}`} title={t('features.volunteerPlan')} />
        <div className="space-y-4 rounded-xl border bg-card p-8 text-center text-sm">
          <p className="mx-auto max-w-lg text-muted-foreground">{t('features.volunteerPlanOff')}</p>
          <Button asChild>
            <Link to={`/events/view/${eventId}/settings?tab=registration`}>
              {t('features.volunteerPlanOpen')}
            </Link>
          </Button>
        </div>
      </div>
    );
  }
  return <VolunteerPlanner key={eventId} event={event} vendors={vendors} />;
}
