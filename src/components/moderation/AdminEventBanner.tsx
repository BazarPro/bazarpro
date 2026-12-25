import { Link } from 'react-router-dom';
import { useQuery } from '../../lib/api/react';
import { ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api/functions';
import type { Doc } from '../../lib/api/types';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert';
import { eventApproval } from '../../lib/eventApproval';
import { EventReviewNotice } from './EventReviewNotice';
import { useTranslation } from 'react-i18next';

/** Reminds administrators that they manage someone else's event, and lets them approve it. */
export function AdminEventBanner({
  event,
}: {
  event: Pick<
    Doc<'events'>,
    '_id' | 'organizerId' | 'visibility' | 'approvalStatus' | 'isApproved'
  >;
}) {
  const { t } = useTranslation('admin');
  const viewer = useQuery(api.users.viewer);
  if (!viewer || viewer.systemRole !== 'admin') return null;
  const review = eventApproval(event) === 'pending' && (
    <EventReviewNotice eventId={event._id} className="mb-6" />
  );
  if (viewer._id === event.organizerId) return review;
  return (
    <>
      <Alert variant="warning" className="mb-6" data-testid="admin-event-banner">
        <ShieldCheck className="h-4 w-4" />
        <AlertTitle>{t('banner.title')}</AlertTitle>
        <AlertDescription>
          <p>
            {t('banner.text')}{' '}
            <Link to="/admin/events" className="font-medium underline">
              {t('banner.link')}
            </Link>
          </p>
        </AlertDescription>
      </Alert>
      {review}
    </>
  );
}
