import { Inbox } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useOptionalQuery } from '../../lib/api/react';
import type { Doc } from '../../lib/api/types';
import { resolveEventFeatures } from '../../shared/eventFeatures';
import { spotsLeft } from '../participation/registrationText';
import { LinkBar } from '../ui/link-bar';

/**
 * How many applications wait for a decision (#419), above the sellers and on the overview.
 * With `openOnly` only while there is something to decide: an open one, or a free place for
 * the waiting list.
 */
export function ApplicationsBar({
  event,
  openOnly = false,
}: {
  event: Pick<Doc<'events'>, '_id' | 'features' | 'vendorLimit' | 'sellerCount'>;
  openOnly?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const list = useOptionalQuery(api.eventApplications.list, { eventId: event._id });
  if (!list) return null;
  const count = (status: string) => list.filter((entry) => entry.status === status).length;
  const open = count('open');
  const waiting = count('waiting');
  // Switched off with some left: they still want an answer
  if (!resolveEventFeatures(event).applications && open + waiting === 0) return null;
  const places = spotsLeft(event);
  const canFill = waiting > 0 && places !== undefined && places > 0;
  if (openOnly && open === 0 && !canFill) return null;
  return (
    <LinkBar
      to={`/events/view/${event._id}/applications`}
      testId="applications-bar"
      icon={Inbox}
      title={t('applications.title')}
      text={
        open > 0
          ? t('applications.bar.open', { count: open })
          : canFill
            ? t('applications.bar.free', { count: places, waiting })
            : waiting > 0
              ? t('applications.bar.waiting', { count: waiting })
              : t('applications.bar.none')
      }
      action={(open > 0 || canFill) && t('applications.bar.decide')}
    />
  );
}
