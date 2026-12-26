import { useQuery } from '../../lib/api/react';
import { Megaphone } from 'lucide-react';
import { api } from '../../lib/api/functions';
import type { Id } from '../../lib/api/types';
import { useTranslation } from 'react-i18next';
import { dateLocale } from '../../i18n/format';
import { BroadcastMessage } from './BroadcastMessage';

/**
 * Messages of the organizer: for sellers on the bazaar page, for the team as a log
 * with recipients. Renders nothing while there are none. Messages from `newSince`
 * on are marked as new.
 */
export function BroadcastList({
  eventId,
  title,
  newSince = Infinity,
}: {
  eventId: Id<'events'>;
  title: string;
  newSince?: number;
}) {
  const { t } = useTranslation();
  const broadcasts = useQuery(api.broadcasts.listEventBroadcasts, { eventId });
  if (!broadcasts || broadcasts.length === 0) return null;

  return (
    <section className="rounded-xl border bg-card p-6">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold">
        <Megaphone className="h-5 w-5 text-muted-foreground" /> {title}
      </h2>
      <ul className="space-y-4">
        {broadcasts.map((broadcast) => (
          <li key={broadcast._id}>
            <BroadcastMessage {...broadcast} isNew={broadcast.createdAt >= newSince}>
              {new Date(broadcast.createdAt).toLocaleString(dateLocale(), {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
              {broadcast.audience === 'helpers'
                ? t('broadcasts.toHelpers', {
                    count: broadcast.recipientCount,
                    audience: [
                      ...(broadcast.tasks ?? []),
                      ...(broadcast.checkoutTeam ? [t('broadcasts.checkoutTeam')] : []),
                    ].join(', '),
                  })
                : broadcast.audience === 'volunteers'
                  ? t('broadcasts.toHelpers', {
                      count: broadcast.recipientCount,
                      audience: t('broadcasts.audience.volunteers'),
                    })
                  : broadcast.audience &&
                    t('broadcasts.recipients', {
                      count: broadcast.recipientCount,
                      audience: t(`broadcasts.audience.${broadcast.audience}`),
                    })}
            </BroadcastMessage>
          </li>
        ))}
      </ul>
    </section>
  );
}
