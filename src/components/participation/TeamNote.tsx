import { MessageSquareText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useOptionalQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { Notice } from '../ui/notice';

/**
 * What the team wrote for the signed-in seller, on the bazaar's page (#435). Its internal
 * note never gets here: the backend has another function for the team.
 */
export function TeamNote({ eventId }: { eventId: Id<'events'> }) {
  const { t } = useTranslation('events');
  const note = useOptionalQuery(api.sellerNotes.getMine, { eventId });
  if (!note) return null;
  return (
    <Notice icon={MessageSquareText} title={t('noteFromTeam.title')}>
      <p className="whitespace-pre-line [overflow-wrap:anywhere]">{note.text}</p>
    </Notice>
  );
}
