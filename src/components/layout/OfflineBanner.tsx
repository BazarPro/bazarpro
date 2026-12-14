import { CloudUpload } from 'lucide-react';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { useCurrentEventId } from '../../hooks/useCurrentEvent';
import { useApiClient, useAuthState, useConnected } from '../../lib/api/react';
import { useSendWhileWaiting } from '../../lib/deviceQueue';
import { useOfflineIntake } from '../../lib/offlineActions';
import { flushQueue } from '../../lib/offlineCheckout';
import { isOfflineAvailable, useDisconnected } from '../../lib/offlineMode';
import { pendingChangesPath, usePendingChanges } from '../../lib/pendingChanges';
import { OfflineNotice } from './OfflineNotice';

export function OfflineBanner() {
  const { t } = useTranslation();
  const { t: translate } = useTranslation('organizer');
  const disconnected = useDisconnected();
  const connected = useConnected();
  const client = useApiClient();
  const { pathname, state } = useLocation();
  const current = useCurrentEventId();
  const { isAuthenticated } = useAuthState();
  const eventId =
    isAuthenticated && isOfflineAvailable()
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
  if (!isAuthenticated || !isOfflineAvailable() || (!disconnected && !changes.count)) return null;
  const label = translate('offlineChanges.pending', { count: changes.count });
  return (
    <OfflineNotice
      title={disconnected ? t('offlineBanner') : label}
      details={disconnected ? t('offlineBannerDetails') : undefined}
      icon={disconnected ? undefined : CloudUpload}
      reconnect={disconnected}
      badge={changes.count ? { count: changes.count, label } : undefined}
      pendingPath={changes.count && eventId ? pendingChangesPath(eventId) : undefined}
    />
  );
}
