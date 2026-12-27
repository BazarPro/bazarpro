import { useTranslation } from 'react-i18next';
import { Notice } from '../../../../../components/ui/notice';
import { api } from '../../../../../lib/api/functions';
import { useDismissed } from '../../../../../hooks/useDismissed';
import { useQuery } from '../../../../../lib/api/react';
import type { FunctionReturnType, Id } from '../../../../../lib/api/types';
import { conflictText } from './conflictText';
import { formatMoment } from './useProvisional';

/**
 * At the desk of the person who sold an item offline that was not to be sold any more
 * (#488): what is too much in their till, until the team has settled it. Closed here, it is
 * still on the settlement page.
 */
export function DeskConflicts({ eventId }: { eventId: Id<'events'> }) {
  const conflicts = useQuery(api.purchases.getSaleConflicts, { eventId });
  const mine = (conflicts ?? []).filter((c) => c.mine && c.resolvedAt === undefined);
  return mine.map((conflict) => <DeskConflict key={conflict._id} conflict={conflict} />);
}

function DeskConflict({
  conflict,
}: {
  conflict: FunctionReturnType<typeof api.purchases.getSaleConflicts>[number];
}) {
  const { t } = useTranslation('organizer');
  const [dismissed, dismiss] = useDismissed(`desk.conflict.${conflict._id}`);
  if (dismissed) return null;
  const { surplus, giveBack, why } = conflictText(t, conflict);
  return (
    <Notice variant="warning" title={surplus} onDismiss={dismiss} data-testid="desk-conflict">
      {t('conflicts.atDesk', { title: conflict.title, time: formatMoment(conflict.soldAt) })} {why}{' '}
      {giveBack} {t('conflicts.atDeskSettle')}
    </Notice>
  );
}
