import { Link } from 'react-router-dom';
import { pendingChangesPath } from '../../../../../lib/pendingChanges';
import { ArrowRight, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { InfoTip } from '../../../../../components/ui/info-tip';
import { DismissButton, Notice } from '../../../../../components/ui/notice';
import { useDismissed } from '../../../../../hooks/useDismissed';
import { Button } from '../../../../../components/ui/button';
import { dateLocale } from '../../../../../i18n/format';
import type { CheckoutSnapshot } from '../../../../../lib/offlineCheckout';

type Props = {
  eventId: string;
  available: boolean;
  disconnected: boolean;
  offline: boolean;
  snapshot: CheckoutSnapshot | null;
  pending: number;
  refreshFailed?: boolean;
  refreshing: boolean;
  refresh: () => Promise<void>;
};

function time(ms: number) {
  return new Date(ms).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
}

/** Whether the cash desk can sell without internet, and what is waiting to be booked. */
export function OfflineCheckoutBanner({
  eventId,
  available,
  disconnected,
  offline,
  snapshot,
  pending,
  refreshFailed,
  refreshing,
  refresh,
}: Props) {
  const { t } = useTranslation('organizer');
  const [dismissed, dismiss] = useDismissed(`desk.${eventId}.offlineReady`);

  if (!available) {
    if (!disconnected) return null;
    // Stays while nothing can be sold: whoever takes money now could not book it
    return (
      <Notice
        variant="warning"
        role="status"
        icon={WifiOff}
        title={
          <span className="flex items-center gap-1">
            {t('checkout.offline.browserTitle')}
            <InfoTip>{t('checkout.offline.browser')}</InfoTip>
          </span>
        }
      >
        {t('checkout.offline.browserText')}
      </Notice>
    );
  }

  const pendingLink = pending > 0 && (
    <Link
      to={pendingChangesPath(eventId)}
      className="inline-flex min-h-8 max-w-full items-center gap-1 font-medium underline underline-offset-4"
    >
      {t(offline ? 'checkout.offline.waiting' : 'checkout.offline.syncing', { count: pending })}
      <ArrowRight className="size-4 shrink-0" />
    </Link>
  );

  if (offline) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-warning-soft px-3 py-1 text-sm text-warning-soft-foreground"
      >
        <div className="flex min-h-8 items-center gap-2">
          <WifiOff className="size-4 shrink-0" />
          {snapshot ? (
            <span>
              <strong>{t('checkout.offlineShort')}</strong> ·{' '}
              {t('checkout.offline.text', { time: time(snapshot.takenAt) })}
            </span>
          ) : (
            <strong>{t('checkout.offline.noCopyTitle')}</strong>
          )}
        </div>
        {!snapshot && <span className="pb-1">{t('checkout.offline.noCopy')}</span>}
        {pendingLink}
      </div>
    );
  }

  // All is well: can be closed. What waits or went wrong shows again
  const settled = !!snapshot && pending === 0 && !refreshFailed;
  if (settled && dismissed) return null;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-muted/60 px-3 py-1 text-sm text-muted-foreground"
    >
      <Wifi className="h-4 w-4 shrink-0 text-success-soft-foreground" />
      <span className="min-w-0 flex-1 basis-40">
        {refreshFailed && (
          <span className="block text-destructive">
            {t('offlineChanges.refreshFailed', { ns: 'common' })}
          </span>
        )}
        {snapshot
          ? t('checkout.offline.ready', { time: time(snapshot.takenAt) })
          : !refreshFailed && t('checkout.offline.loading')}
      </span>
      {pendingLink}
      <Button
        variant="ghost"
        size="sm"
        className="ml-auto h-9 gap-1.5 px-2"
        aria-label={t('checkout.offline.refresh')}
        onClick={() => void refresh()}
        disabled={refreshing}
      >
        <RefreshCw className={refreshing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
        <span className="max-sm:hidden">{t('checkout.offline.refresh')}</span>
      </Button>
      {settled && <DismissButton onClick={dismiss} />}
    </div>
  );
}
