import { useTranslation } from 'react-i18next';
import { dateLocale } from '../../i18n/format';
import { getEventProductStatusTitle } from '../../lib/eventProductStatus';
import type { usePendingChanges } from '../../lib/pendingChanges';
import { formatPrice } from '../../lib/utils';

export function PendingChanges({ changes }: { changes: ReturnType<typeof usePendingChanges> }) {
  const { t } = useTranslation('organizer');
  const entries = [
    ...changes.sales.map((sale) => ({
      id: sale.deskSaleId,
      time: sale.soldAt,
      label: t('offlineChanges.sale', { ns: 'common' }),
      detail: sale.items
        .map((item) => item.title + ' · ' + formatPrice(item.paid) + ' €')
        .join(', '),
    })),
    ...changes.actions.map((action) => ({
      id: action.id,
      time: action.doneAt,
      detail: action.label,
      label:
        action.name === 'eventProducts.updateProductStatus'
          ? getEventProductStatusTitle(action.args.status)
          : action.name === 'eventProducts.setEventProductNote'
            ? t('offlineChanges.note', { ns: 'common' })
            : t('offlineChanges.intake', { ns: 'common' }),
    })),
  ].sort((a, b) => b.time - a.time);
  return (
    <ul className="mt-2 max-h-[35vh] divide-y overflow-y-auto overscroll-contain text-sm">
      {entries.map((entry) => (
        <li key={entry.id} className="py-2">
          <div className="flex items-center justify-between gap-3 font-medium">
            {entry.label}
            <time className="text-xs tabular-nums">
              {new Date(entry.time).toLocaleTimeString(dateLocale(), {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </time>
          </div>
          <div className="break-words">{entry.detail}</div>
        </li>
      ))}
    </ul>
  );
}
