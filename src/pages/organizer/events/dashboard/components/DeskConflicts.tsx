import { useTranslation } from 'react-i18next';
import { Notice } from '../../../../../components/ui/notice';
import { api } from '../../../../../lib/api/functions';
import { useQuery } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import { conflictText } from './conflictText';
import { formatMoment } from './useProvisional';

/**
 * At the desk of the person who sold an item offline that was not to be sold any more
 * (#488): what is too much in their till, until the team has settled it.
 */
export function DeskConflicts({ eventId }: { eventId: Id<'events'> }) {
  const { t } = useTranslation('organizer');
  const conflicts = useQuery(api.purchases.getSaleConflicts, { eventId });
  const mine = (conflicts ?? []).filter((c) => c.mine && c.resolvedAt === undefined);
  return mine.map((conflict) => {
    const { surplus, giveBack, why } = conflictText(t, conflict);
    return (
      <Notice key={conflict._id} variant="warning" title={surplus} data-testid="desk-conflict">
        {t('conflicts.atDesk', { title: conflict.title, time: formatMoment(conflict.soldAt) })}{' '}
        {why} {giveBack} {t('conflicts.atDeskSettle')}
      </Notice>
    );
  });
}
