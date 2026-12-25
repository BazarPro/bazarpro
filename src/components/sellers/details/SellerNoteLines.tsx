import { Eye, StickyNote } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../../lib/api/functions';
import { useOptionalQuery } from '../../../lib/api/react';
import type { Id } from '../../../lib/api/types';
import { cn } from '../../../lib/utils';

/** Both notes on a seller, to read while working on their items; written in the details. */
export function SellerNoteLines({
  eventId,
  sellerId,
  className,
}: {
  eventId: Id<'events'>;
  sellerId: Id<'users'>;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const all = useOptionalQuery(api.sellerNotes.listForEvent, { eventId });
  const notes = all?.find((entry) => entry.sellerId === sellerId);
  if (!notes) return null;
  return (
    <ul className={cn('space-y-1.5 text-sm', className)}>
      {notes.team && (
        <li className="flex items-start gap-2">
          <StickyNote aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">
            <span className="font-medium">
              {t('sellerNote.team')} ({t('sellerNote.teamAudience')}):
            </span>{' '}
            {notes.team.text}
          </span>
        </li>
      )}
      {notes.seller && (
        <li className="flex items-start gap-2">
          <Eye aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">
            <span className="font-medium">{t('sellerNote.sharedLine')}:</span> {notes.seller.text}
          </span>
        </li>
      )}
    </ul>
  );
}
