import { FileSpreadsheet, History } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useOptionalQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { formatDateTimeDE } from '../../lib/utils';
import { LinkBar } from '../ui/link-bar';

/**
 * Where the invited regulars stand, in one line above the sellers and on the overview; leads
 * to their page. With `openOnly` only while something is left to do. Without a list, `offer`
 * says that there can be one: whoever comes from another program starts with it.
 */
export function RegularsBar({
  eventId,
  openOnly = false,
  offer = false,
}: {
  eventId: Id<'events'>;
  openOnly?: boolean;
  offer?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const list = useOptionalQuery(api.invitationLists.get, { eventId });
  if (!list) return null;
  const to = `/events/view/${eventId}/regulars`;
  if (list.entries.length === 0)
    return offer ? (
      <LinkBar
        to={to}
        testId="regulars-bar"
        icon={FileSpreadsheet}
        title={t('regulars.bar.offer')}
        text={t('regulars.bar.offerText')}
        action={t('regulars.bar.import')}
      />
    ) : null;
  const count = (status: string) => list.entries.filter((entry) => entry.status === status).length;
  const waiting = list.entries.filter((entry) => entry.status === 'waiting');
  const sendAt = waiting.find((entry) => entry.sendAt !== undefined)?.sendAt;
  const unplanned = waiting.length > 0 && sendAt === undefined;
  if (openOnly && !unplanned) return null;
  const text = unplanned
    ? t('regulars.bar.waiting', { count: waiting.length })
    : waiting.length > 0
      ? !list.canSend && sendAt! <= Date.now()
        ? t('regulars.plan.afterPublication', { count: waiting.length })
        : t('regulars.bar.planned', { count: waiting.length, time: formatDateTimeDE(sendAt!) })
      : t('regulars.bar.joined', { joined: count('joined'), total: list.entries.length });
  return (
    <LinkBar
      to={to}
      testId="regulars-bar"
      icon={History}
      title={t('regulars.title')}
      text={text}
      action={unplanned && t('regulars.bar.plan')}
    />
  );
}
