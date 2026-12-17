import i18n from '../../i18n';
import { formatDateTimeDE } from '../../lib/utils';
import { getItemRegistrationState, type ItemRegistrationEvent } from '../../shared/eventFeatures';

/** What sellers read about announcing items (#331): "Artikel anmelden bis …" or why not. */
export function itemRegistrationText(event: ItemRegistrationEvent, now: number): string {
  const { open, closesAt } = getItemRegistrationState(event, now);
  if (open) {
    return i18n.t('itemRegistration.until', { ns: 'events', time: formatDateTimeDE(closesAt) });
  }
  return closesAt <= now
    ? i18n.t('itemRegistration.closedSince', { ns: 'events', time: formatDateTimeDE(closesAt) })
    : i18n.t('itemRegistration.closed', { ns: 'events' });
}
