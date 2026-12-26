import { useTranslation } from 'react-i18next';
import { dateLocale } from '../../../../../i18n/format';
import { useApiClient } from '../../../../../lib/api/react';
import type { FunctionReference, Id } from '../../../../../lib/api/types';
import { useDisconnected } from '../../../../../lib/offlineMode';
import { usePendingChanges } from '../../../../../lib/pendingChanges';

/** "14:32", with the day when it is not today */
export function formatMoment(timestamp: number): string {
  const today = new Date(timestamp).toDateString() === new Date().toDateString();
  return new Date(timestamp).toLocaleString(dateLocale(), {
    ...(today ? {} : { day: 'numeric', month: 'numeric', year: '2-digit' }),
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Why the figures of a query about sales are not final yet (#407): sales of this device that
 * are not booked, items of offline sales the backend could not book, no connection. Empty
 * when nothing of it is known; that nobody has sold for a while is no reason.
 */
export function useProvisional(
  eventId: Id<'events'>,
  openConflicts: number,
  query: FunctionReference<'query'>,
  args: Record<string, unknown> = { eventId }
): { reasons: string[]; waiting: number } {
  const { t } = useTranslation('organizer');
  const { sales } = usePendingChanges(eventId);
  const disconnected = useDisconnected();
  const client = useApiClient();
  const at = disconnected ? client.answeredAt(query, args as never) : undefined;
  return {
    waiting: sales.length,
    reasons: [
      ...(sales.length > 0 ? [t('cashiers.waiting', { count: sales.length })] : []),
      ...(openConflicts > 0 ? [t('cashiers.conflicts', { count: openConflicts })] : []),
      ...(disconnected
        ? [
            at === undefined
              ? t('cashiers.noConnection')
              : t('cashiers.asOf', { time: formatMoment(at) }),
          ]
        : []),
    ],
  };
}
