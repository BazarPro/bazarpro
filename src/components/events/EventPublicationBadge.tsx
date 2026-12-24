import { useTranslation } from 'react-i18next';
import { useNowPassing } from '../../hooks/useNowPassing';
import type { Doc } from '../../lib/api/types';
import { publication } from '../../lib/publication';
import { Badge } from '../ui/badge';

/** That others do not see the bazaar yet; nothing once it is published. */
export function EventPublicationBadge({
  event,
}: {
  event: Pick<Doc<'events'>, 'heldBack' | 'publishAt'>;
}) {
  const { t } = useTranslation('organizer');
  const state = publication(event, useNowPassing([event.publishAt]));
  if (state === 'published') return null;
  return <Badge variant="outline">{t(`publication.badge.${state}`)}</Badge>;
}
