import { ChevronRight, History } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api/functions';
import { useOptionalQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { formatDateTimeDE } from '../../lib/utils';

/**
 * Where the invited regulars stand, in one line above the sellers and on the overview; leads
 * to their page. Nothing without a list; with `openOnly` only while something is left to do.
 */
export function RegularsBar({
  eventId,
  openOnly = false,
}: {
  eventId: Id<'events'>;
  openOnly?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const list = useOptionalQuery(api.invitationLists.get, { eventId });
  if (!list?.entries.length) return null;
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
    <Link
      to={`/events/view/${eventId}/regulars`}
      data-testid="regulars-bar"
      className="group flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5"
    >
      <History className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{t('regulars.title')}</span>
        <span className="text-muted-foreground max-sm:block">
          <span className="max-sm:hidden"> · </span>
          {text}
        </span>
      </span>
      {unplanned && (
        <span className="shrink-0 font-medium text-primary dark:text-foreground">
          {t('regulars.bar.plan')}
        </span>
      )}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
