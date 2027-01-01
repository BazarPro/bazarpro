import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, GraduationCap, Maximize2, Minimize2 } from 'lucide-react';
import { BrandMark } from '../../../../components/layout/BrandMark';
import { Button } from '../../../../components/ui/button';
import { PageSkeleton } from '../../../../components/ui/loading';
import { PageHeader } from '../../../../components/ui/page-header';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import type { Id } from '../../../../lib/api/types';
import { useOfflineCheckout } from '../../../../lib/offlineCheckout';
import { cn } from '../../../../lib/utils';
import { CashDesk } from './checkout/CashDesk';
import { useLiveDesk } from './checkout/useLiveDesk';
import { OfflineQueueRefused } from './components/OfflineQueueRefused';

export function CheckoutPage({ fullscreen = false }: { fullscreen?: boolean }) {
  const { eventId } = useParams<{ eventId: string }>();
  const { isLoading, can } = useEventAccess(eventId as Id<'events'>);
  if (isLoading) return <PageSkeleton />;
  if (!can('sale')) return <NoCashDesk eventId={eventId} />;
  // Another bazaar is another desk: nothing of the cart or the payment goes along
  return <LiveCashDesk key={eventId} eventId={eventId as Id<'events'>} fullscreen={fullscreen} />;
}

/** The cash desk in full screen, for a tablet or laptop at the bazaar. */
export function FullscreenCheckoutPage() {
  return <CheckoutPage fullscreen />;
}

/**
 * Without the right to sell: no cash desk, but sales this device took offline before
 * still go out (and are refused with "helper.sale"), so they show here with a retry for
 * once the organizer allows selling again, instead of staying on the device unseen.
 */
function NoCashDesk({ eventId }: { eventId: string | undefined }) {
  const { t } = useTranslation('organizer');
  const { t: tErrors } = useTranslation('errors');
  const offline = useOfflineCheckout(eventId);
  return (
    <div className="page-wide space-y-6">
      {offline.pending > 0 && (
        <OfflineQueueRefused
          message={offline.refusedWith ?? tErrors('helper.sale')}
          pending={t('checkout.offline.pending', { count: offline.pending })}
          retry={offline.retry}
        />
      )}
      <div className="p-8 text-center">{tErrors('helper.sale')}</div>
    </div>
  );
}

/** The bazaar's cash desk with what is around it: the page's title or the full-screen bar. */
function LiveCashDesk({ eventId, fullscreen }: { eventId: Id<'events'>; fullscreen: boolean }) {
  const { t } = useTranslation('organizer');
  const desk = useLiveDesk(eventId);
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as {
    fromProducts?: unknown;
    addProductId?: string;
    scan?: boolean;
  } | null;
  const fromProducts = state?.fromProducts;
  const showBack =
    typeof fromProducts === 'string' &&
    fromProducts.split('?')[0] === `/events/view/${eventId}/products`;

  // An item from the scanner while the desk is open; otherwise the stored cart has it
  const addProductId = state?.addProductId;
  useEffect(() => {
    // In the cart now (effects of the desk run first). The browser keeps this state over a
    // reload, where it would put the item back into a cart that was emptied or paid
    if (addProductId) navigate(location, { replace: true, state: { fromProducts } });
  }, [addProductId, fromProducts, location, navigate]);

  // "Scannen" in the tab bar or the header, while this page is open
  const [scanKey, setScanKey] = useState<string>();
  const scan = !!state?.scan;
  useEffect(() => {
    if (!scan) return;
    setScanKey(location.key);
    navigate(location, { replace: true, state: { fromProducts } });
  }, [scan, fromProducts, location, navigate]);

  const cashDesk = (
    <CashDesk
      desk={desk}
      fullscreen={fullscreen}
      incoming={addProductId ? { productId: addProductId, key: location.key } : undefined}
      scanKey={scanKey}
      emptyAction={
        <Button asChild variant="outline" size="sm" className="mt-1">
          <Link to={`/events/view/${eventId}/checkout/training`}>
            <GraduationCap className="size-4" aria-hidden="true" />
            {t('training.start')}
          </Link>
        </Button>
      }
    />
  );

  if (fullscreen) {
    return (
      <div className="flex min-h-svh flex-col">
        <DeskBar
          eventTitle={desk.event?.title}
          offline={desk.offline.disconnected}
          onLeave={() => navigate(`/events/view/${eventId}/checkout`)}
        />
        <div className="mx-auto w-full max-w-[96rem] flex-1 space-y-6 p-4 lg:p-6">{cashDesk}</div>
      </div>
    );
  }
  return (
    <div className="page-wide space-y-2 lg:space-y-6">
      <PageHeader
        className="flex-row items-center justify-between"
        title={
          <span className="flex items-center gap-2">
            {showBack && (
              <Button asChild size="icon" variant="ghost">
                <Link
                  to={fromProducts}
                  replace
                  aria-label={t('offlineChanges.back', { ns: 'common' })}
                >
                  <ArrowLeft className="h-5 w-5" />
                </Link>
              </Button>
            )}
            {t('checkout.title')}
            {!desk.offline.disconnected && (
              <span className="flex items-center gap-1.5 text-sm font-normal text-muted-foreground lg:hidden">
                <span className="size-2 rounded-full bg-success" />
                {t('checkout.online')}
              </span>
            )}
          </span>
        }
        actions={
          <Button
            asChild
            variant="outline"
            className="max-sm:size-10 max-sm:px-0"
            aria-label={t('checkout.fullscreen')}
          >
            <Link to={`/events/view/${eventId}/checkout/fullscreen`}>
              <Maximize2 className="h-4 w-4" />
              <span className="max-sm:hidden">{t('checkout.fullscreen')}</span>
            </Link>
          </Button>
        }
      />
      {cashDesk}
    </div>
  );
}

/**
 * The bar of the full-screen desk: which bazaar, whether the desk is online, and the
 * way back. Dark petrol in both themes, so the desk reads as its own place.
 */
function DeskBar({
  eventTitle,
  offline,
  onLeave,
}: {
  eventTitle: string | undefined;
  offline: boolean;
  onLeave: () => void;
}) {
  const { t } = useTranslation('organizer');
  return (
    <header className="flex items-center gap-3 bg-primary-shade dark:bg-brand-panel px-4 py-2.5 text-white sm:gap-4 sm:px-6">
      <BrandMark onDark className="h-7 w-7" />
      <p className="min-w-0 flex-1 truncate text-sm">
        <span className="font-bold">{t('checkout.title')}</span>
        {eventTitle && <span className="text-white/75"> · {eventTitle}</span>}
      </p>
      <span className="flex shrink-0 items-center gap-2 text-sm text-white/85">
        <span
          aria-hidden="true"
          className={cn('size-2 rounded-full', offline ? 'bg-on-dark-warn' : 'bg-on-dark-ok')}
        />
        {offline ? t('checkout.offlineShort') : t('checkout.online')}
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={onLeave}
        className="shrink-0 border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white dark:bg-white/10"
      >
        <Minimize2 className="h-4 w-4" />
        <span className="max-sm:sr-only">{t('checkout.leave')}</span>
      </Button>
    </header>
  );
}
