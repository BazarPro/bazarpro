import { Bluetooth, LogOut, Nfc, Settings } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '../../../../../components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../../components/ui/alert-dialog';
import { getUserFacingErrorMessage } from '../../../../../lib/errors';
import { formatPrice } from '../../../../../lib/utils';
import { useSumUpReturn, type SumUpState } from '../../../../../native/sumup';
import { useSumUpReturnToast } from '../../components/useSumUpReturnToast';
import { sumUpSettingsPath } from './sumUpSettingsPath';

/**
 * SumUp on this device, under the payment method "card": the organizer's SumUp account
 * (connected once for the team, or logged in on the device), the reader or Tap to Pay.
 * Without it the desk records the card payment by hand, as with any other terminal.
 */
export function SumUpPanel({
  sumUp,
  disabled,
  eventId,
}: {
  sumUp: SumUpState;
  disabled: boolean;
  eventId: string;
}) {
  const { t } = useTranslation('organizer');
  const busy = disabled || sumUp.busy;
  const act = (action: () => Promise<void>) => () =>
    void action().catch((error: unknown) => toast.error(getUserFacingErrorMessage(error)));
  useSumUpReturn(useSumUpReturnToast());

  if (sumUp.loggedIn === null) {
    return <p className="text-xs text-muted-foreground">{t('checkout.sumup.checking')}</p>;
  }
  // Connected once for the team, in the event settings
  if (sumUp.mode === 'oauth' && !sumUp.connected) {
    return (
      <div className="flex w-full items-center gap-3 rounded-lg border border-dashed px-3 py-2">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          {t(sumUp.mayConnect ? 'checkout.solo.notConnected' : 'checkout.sumup.notConnected')}
        </p>
        {sumUp.mayConnect && (
          <Button asChild size="sm" variant="ghost" className="h-8 shrink-0 gap-1.5 px-2 text-xs">
            <Link to={sumUpSettingsPath(eventId)}>
              <Settings className="h-3.5 w-3.5" />
              {t('checkout.solo.toSettings')}
            </Link>
          </Button>
        )}
      </div>
    );
  }
  if (!sumUp.loggedIn) {
    const oauth = sumUp.mode === 'oauth';
    return (
      <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border px-3 py-2">
        <p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">
          {t(oauth ? 'checkout.sumup.tokenFailed' : 'checkout.sumup.loggedOut')}
        </p>
        <Button size="sm" variant="outline" disabled={busy} onClick={act(sumUp.login)}>
          {t(oauth ? 'checkout.sumup.retry' : 'checkout.sumup.login')}
        </Button>
      </div>
    );
  }
  // One line, as tight as the cash row it stands in for: the device, a way to switch
  // between reader and Tap to Pay, the reader settings and, on a device login, logging out
  const tapToPay = sumUp.tapToPay.selected;
  const DeviceIcon = tapToPay ? Nfc : Bluetooth;
  return (
    <div className="flex w-full items-center gap-2 rounded-lg border px-3 py-1.5">
      <DeviceIcon aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1 truncate text-sm">
        <span className="font-medium">
          {tapToPay ? sumUp.tapToPay.name : t('checkout.sumup.reader')}
        </span>
        {sumUp.merchantCode && (
          <span className="text-muted-foreground max-sm:hidden"> · SumUp {sumUp.merchantCode}</span>
        )}
      </p>
      {sumUp.tapToPay.available && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 shrink-0 px-2 text-xs"
          disabled={busy}
          onClick={() => sumUp.selectTapToPay(!tapToPay)}
        >
          {tapToPay ? t('checkout.sumup.useReader') : t('checkout.sumup.useTapToPay')}
        </Button>
      )}
      {!tapToPay && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-8 shrink-0"
          aria-label={t('checkout.sumup.readerSettings')}
          title={t('checkout.sumup.readerSettings')}
          disabled={busy}
          onClick={act(sumUp.openReaderSettings)}
        >
          <Settings className="h-4 w-4" />
        </Button>
      )}
      {/* The organizer's connection is for the whole team; it is ended in the settings */}
      {sumUp.mode !== 'oauth' && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-8 shrink-0"
          aria-label={t('checkout.sumup.logout')}
          title={t('checkout.sumup.logout')}
          disabled={busy}
          onClick={act(sumUp.logout)}
        >
          <LogOut className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

/**
 * SumUp lost the reply: the card may have been charged. The cashier looks it up in the
 * SumUp app; only they can say whether the sale is paid.
 */
export function SumUpUnclearDialog({
  total,
  open,
  booking,
  onPaid,
  onNotPaid,
}: {
  total: number;
  open: boolean;
  booking: boolean;
  onPaid: () => void;
  onNotPaid: () => void;
}) {
  const { t } = useTranslation('organizer');
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && !booking && onNotPaid()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('checkout.sumup.unclearTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('checkout.sumup.unclearText', { total: formatPrice(total) })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={booking}>{t('checkout.sumup.notPaid')}</AlertDialogCancel>
          <AlertDialogAction
            loading={booking}
            disabled={booking}
            onClick={(event) => {
              // Stays open while the sale is booked
              event.preventDefault();
              onPaid();
            }}
          >
            {t('checkout.sumup.paid')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
