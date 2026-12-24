import { ChevronRight, FileSpreadsheet, History, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api/functions';
import { useOptionalQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { formatDateTimeDE } from '../../lib/utils';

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
  if (list.entries.length === 0)
    return offer ? (
      <Bar
        eventId={eventId}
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
    <Bar
      eventId={eventId}
      icon={History}
      title={t('regulars.title')}
      text={text}
      action={unplanned && t('regulars.bar.plan')}
    />
  );
}

function Bar({
  eventId,
  icon: Icon,
  title,
  text,
  action,
}: {
  eventId: Id<'events'>;
  icon: LucideIcon;
  title: string;
  text: string;
  action: ReactNode;
}) {
  return (
    <Link
      to={`/events/view/${eventId}/regulars`}
      data-testid="regulars-bar"
      className="group flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{title}</span>
        <span className="text-muted-foreground max-sm:block">
          <span className="max-sm:hidden"> · </span>
          {text}
        </span>
      </span>
      {action && (
        <span className="shrink-0 font-medium text-primary dark:text-foreground">{action}</span>
      )}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
