import { CloudUpload } from 'lucide-react';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { useCurrentEventId } from '../../hooks/useCurrentEvent';
import { useApiClient, useConnected } from '../../lib/api/react';
import { useSendWhileWaiting } from '../../lib/deviceQueue';
import { useOfflineIntake } from '../../lib/offlineActions';
import { flushQueue } from '../../lib/offlineCheckout';
import { isOfflineAvailable, useDisconnected } from '../../lib/offlineMode';
import { usePendingChanges } from '../../lib/pendingChanges';
import { OfflineNotice } from './OfflineNotice';
import { PendingChanges } from './PendingChanges';

export function OfflineBanner() {
  const { t } = useTranslation();
  const { t: translate } = useTranslation('organizer');
  const disconnected = useDisconnected();
  const connected = useConnected();
  const client = useApiClient();
  const { pathname, state } = useLocation();
  const current = useCurrentEventId();
  const eventId = isOfflineAvailable()
    ? (current.pageEventId ?? state?.eventId ?? current.eventId)
    : undefined;
  const changes = usePendingChanges(eventId);
  useOfflineIntake(eventId);
  const sync = useCallback(async () => {
    if (!eventId) return;
    try {
      const { booked, conflicts } = await flushQueue(client, eventId);
      if (conflicts) toast.warning(translate('checkout.offline.conflicts', { count: conflicts }));
      else if (booked) toast.success(translate('checkout.offline.synced', { count: booked }));
    } catch {
      // The queue keeps the sales. Permanent refusals are resolved at checkout.
    }
  }, [client, eventId, translate]);
  useSendWhileWaiting({
    waiting:
      connected &&
      !pathname.includes('/checkout') &&
      changes.sales.length > 0 &&
      !changes.refusedWith,
    pending: changes.sales.length,
    send: sync,
  });
  if (!isOfflineAvailable() || (!disconnected && !changes.count)) return null;
  const label = translate('offlineChanges.pending', { count: changes.count });
  return (
    <OfflineNotice
      title={disconnected ? t('offlineBanner') : label}
      details={disconnected ? t('offlineBannerDetails') : undefined}
      icon={disconnected ? undefined : CloudUpload}
      reconnect={disconnected}
      badge={changes.count ? { count: changes.count, label } : undefined}
      content={changes.count ? <PendingChanges changes={changes} /> : undefined}
    />
  );
}
