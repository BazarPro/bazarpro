import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { EventNotFound } from '../../../../components/events/EventNotFound';
import { SlotPlanner } from '../../../../components/slots/SlotPlanner';
import { Button } from '../../../../components/ui/button';
import { PageHeader } from '../../../../components/ui/page-header';
import { PageSkeleton } from '../../../../components/ui/loading';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import type { Id } from '../../../../lib/api/types';

export function SlotsPage() {
  const { t } = useTranslation(['organizer', 'events']);
  const eventId = useParams().eventId as Id<'events'>;
  const { isLoading, canManage, canLead } = useEventAccess(eventId);
  const allowed = canManage || canLead;
  const event = useQuery(api.events.getEvent, allowed ? { id: eventId } : 'skip');
  if (isLoading) return <PageSkeleton />;
  if (!allowed) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;
  if (event === null) return <EventNotFound />;
  if (!event) return <PageSkeleton />;
  if (!event.features?.timeSlots) {
    return (
      <div className="page-wide space-y-6">
        <PageHeader back={`/events/view/${eventId}`} title={t('events:slots.title')} />
        <div className="space-y-4 rounded-xl border bg-card p-8 text-center text-sm">
          <p className="mx-auto max-w-lg text-muted-foreground">{t('slots.offText')}</p>
          {canLead && (
            <Button asChild className="h-auto min-h-10 whitespace-normal">
              <Link to={`/events/view/${eventId}/settings?tab=logistics`}>
                {t('slots.offOpen')}
              </Link>
            </Button>
          )}
        </div>
      </div>
    );
  }
  return <SlotPlanner key={eventId} event={event} />;
}
