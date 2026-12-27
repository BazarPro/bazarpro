import { Notice } from '../../../../../components/ui/notice';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { useState } from 'react';
import { ArrowRight, Banknote, Gift, HandHelping, Info, Landmark, PackageOpen } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../../../../components/ui/button';
import { Checkbox } from '../../../../../components/ui/checkbox';
import { Label } from '../../../../../components/ui/label';
import { Switch } from '../../../../../components/ui/switch';
import { SettlementSums } from '../../../../../components/sellers/SettlementSums';
import { dateLocale } from '../../../../../i18n/format';
import { formatDateTimeDE, formatPrice } from '../../../../../lib/utils';
import { goesByTransfer } from '../../../../../lib/sellerWork';
import type { VendorWithCalculations } from '../../../../../lib/api/types';
import { useTranslation } from 'react-i18next';
import { ItemsBack, type ItemBack } from './ItemsBack';

/** "17:00" today, with the day when the bazaar goes on longer */
function endTime(end: number) {
  const date = new Date(end);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(dateLocale(), {
    ...(today ? {} : { weekday: 'short', day: '2-digit', month: '2-digit' }),
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface VendorSettlementProps {
  vendor: VendorWithCalculations;
  commissionPercent: number;
  /** Unsold items still at the bazaar: back to the seller, or a donation they released (#423) */
  itemsToReturn: ItemBack[];
  soldCount: number;
  returnedCount: number;
  donatedCount?: number;
  /** Registered items that were never handed in. */
  notHandedInCount: number;
  isSubmitting: boolean;
  /** Without a connection nothing can be settled (#492) */
  disconnected?: boolean;
  /** With the items that stay as a donation */
  onSettle: (donatedProductIds: string[]) => Promise<void>;
  /** `restoreItems`: also put what this settlement returned back on sale */
  onUndo: (restoreItems: boolean) => Promise<void>;
  /** The end of the bazaar while it runs: its items are still on sale */
  runningUntil?: number;
  /** Items this settlement returned, which taking it back can put on sale again */
  restorableCount?: number;
  /** Items without money: for who gets it by transfer and picks up the rest in person */
  onReturn?: (donatedProductIds: string[]) => Promise<void>;
  /** The money went out from the bazaar's account; the items stay as they are */
  onTransferred?: () => Promise<void>;
  /** The files for the bank, for whoever may see them */
  transfersPath?: string;
}

/**
 * Settling a seller at the end of the bazaar. In cash both happen at once: hand back the unsold
 * items, pay out the sales minus the fees, one confirmation. By transfer the money comes days
 * later: the items go back on their own, and the page says loudly not to pay in cash.
 */
export function VendorSettlement({
  vendor,
  commissionPercent,
  itemsToReturn: unsoldItems,
  soldCount,
  returnedCount,
  donatedCount = 0,
  notHandedInCount,
  isSubmitting,
  disconnected = false,
  onSettle,
  onUndo,
  runningUntil,
  restorableCount = 0,
  onReturn,
  onTransferred,
  transfersPath,
}: VendorSettlementProps) {
  const { t } = useTranslation('organizer');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [undoOpen, setUndoOpen] = useState(false);
  const [moneyBack, setMoneyBack] = useState(false);
  const [restoreItems, setRestoreItems] = useState(true);
  const name = vendor.name ?? t('settle.seller');
  const itemsToReturn = unsoldItems.filter((item) => !item.donationReleased);
  const donations = unsoldItems.filter((item) => item.donationReleased);
  // With an intake fee and few sales the seller pays the bazaar instead
  const owes = vendor.payout < -0.005;
  const amount = formatPrice(Math.abs(vendor.payout));
  const viaBank = goesByTransfer(vendor);
  const byTransfer = viaBank || (vendor.paid && vendor.payout > 0.005 && !!vendor.paidByTransfer);
  const PayoutIcon = byTransfer ? Landmark : Banknote;
  const settledText =
    vendor.payout > 0.005
      ? t(byTransfer ? 'settle.transferred' : 'settle.paidOut', { amount })
      : owes
        ? t('settle.feeReceived', { amount, name })
        : t('settle.nothing');
  const hasMoney = Math.abs(vendor.payout) > 0.005;

  const returnButton = onReturn && (
    <Button
      variant="soft"
      className="mt-4 h-auto min-h-10 whitespace-normal"
      disabled={isSubmitting || disconnected}
      onClick={() => void onReturn(donations.map((item) => item._id))}
    >
      <HandHelping className="h-4 w-4" /> {t('settle.returnNow', { count: unsoldItems.length })}
    </Button>
  );

  if (vendor.paid) {
    return (
      <div className="space-y-3">
        <Notice variant="success" title={t('settle.settled')}>
          {settledText}
          {returnedCount > 0 && t('settle.returned', { count: returnedCount })}
          {donatedCount > 0 &&
            `, ${t('team.settleDonated', { ns: 'leftovers', count: donatedCount })}`}
          .
        </Notice>
        {onReturn && unsoldItems.length > 0 && (
          <section className="rounded-xl border bg-background p-4">
            <h3 className="mb-2 font-semibold">{t('settle.returnTitle')}</h3>
            <ItemsBack name={name} itemsToReturn={itemsToReturn} donations={donations} />
            {returnButton}
          </section>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          disabled={disconnected}
          onClick={() => {
            setMoneyBack(false);
            setRestoreItems(true);
            setUndoOpen(true);
          }}
        >
          {t('settle.undo')}
        </Button>
        <ConfirmDialog
          open={undoOpen}
          onOpenChange={setUndoOpen}
          title={t('settle.undoTitle')}
          description={
            <div className="space-y-2">
              <p>
                {t('settle.undoText', { name })}
                {vendor.payout > 0.005 &&
                  t(byTransfer ? 'settle.undoTransfer' : 'settle.undoTakeBack', { amount, name })}
                {owes && t('settle.undoGiveBack', { amount, name })}
              </p>
              <p>{t(restorableCount > 0 ? 'settle.undoAgain' : 'settle.undoReturned')}</p>
            </div>
          }
          confirmLabel={t('settle.undoConfirm')}
          loading={isSubmitting}
          disabled={disconnected || (hasMoney && !moneyBack)}
          onConfirm={async (e) => {
            e.preventDefault();
            await onUndo(restorableCount > 0 && restoreItems);
            setUndoOpen(false);
          }}
          destructive
        >
          {restorableCount > 0 && (
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="settlement-restore" className="cursor-pointer leading-snug">
                {t('settle.restoreItems', { count: restorableCount })}
              </Label>
              <Switch
                id="settlement-restore"
                checked={restoreItems}
                onCheckedChange={(checked) => setRestoreItems(!!checked)}
                disabled={isSubmitting}
              />
            </div>
          )}
          {hasMoney && (
            <div className="flex items-start gap-3 rounded-md border border-foreground p-4">
              <Checkbox
                className="border-foreground"
                id="payout-money-back"
                checked={moneyBack}
                onCheckedChange={(checked) => setMoneyBack(!!checked)}
                disabled={isSubmitting}
              />
              <Label htmlFor="payout-money-back" className="cursor-pointer leading-snug">
                {owes
                  ? t('settle.gaveBack', { amount, name })
                  : t(byTransfer ? 'settle.transferBack' : 'settle.tookBack', { amount, name })}
              </Label>
            </div>
          )}
        </ConfirmDialog>
      </div>
    );
  }

  // Never handed in: the backend refuses to settle them (#330)
  if (vendor.settlement === 'nothingHandedIn') {
    return (
      <p className="flex items-start gap-3 rounded-xl border bg-background p-4 text-sm text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        {t('settle.nothingHandedIn', { name })}
      </p>
    );
  }
  // No money either way and nothing to give back: there is nothing to confirm
  if (vendor.settlement === 'clear') {
    return (
      <Notice variant="success" title={t('settle.clear')}>
        {t('settle.clearText')}
      </Notice>
    );
  }

  if (viaBank) {
    const pending = vendor.pendingTransfer;
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section
          className="rounded-xl border-2 border-primary/30 bg-background p-4"
          data-testid="by-transfer"
        >
          <h3 className="mb-2 flex items-center gap-2 font-semibold">
            <Landmark aria-hidden className="h-5 w-5 text-primary" />
            {t(pending ? 'settle.onTheWay' : 'settle.goesToAccount')}
          </h3>
          <Notice variant="warning" title={t('settle.notInCash')} className="mb-3">
            {pending
              ? t('settle.inFile', {
                  time: formatDateTimeDE(pending.exportedAt),
                  amount: formatPrice(pending.amount),
                })
              : t('settle.notInFile')}
          </Notice>
          <SettlementSums vendor={vendor} soldCount={soldCount} percent={commissionPercent} />
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            {transfersPath && (
              <Button asChild variant={pending ? 'default' : 'outline'} size="sm">
                <Link to={transfersPath}>
                  {t(pending ? 'settle.bookFile' : 'settle.openTransfers')}
                  <ArrowRight aria-hidden className="h-4 w-4" />
                </Link>
              </Button>
            )}
            {!pending && onTransferred && (
              <Button
                variant="ghost"
                size="sm"
                disabled={isSubmitting || disconnected}
                onClick={() => setConfirmOpen(true)}
              >
                {t('settle.transferredMyself')}
              </Button>
            )}
          </div>
        </section>
        <section className="rounded-xl border bg-background p-4">
          <h3 className="mb-2 flex items-center gap-2 font-semibold">
            <PackageOpen aria-hidden className="h-5 w-5 text-primary" />
            {t('settle.returnTitle')}
          </h3>
          <ItemsBack name={name} itemsToReturn={itemsToReturn} donations={donations} />
          {unsoldItems.length > 0 && runningUntil !== undefined && (
            <p className="mt-3 text-sm text-warning-soft-foreground">
              {t('settle.running', { time: endTime(runningUntil) })}
            </p>
          )}
          {unsoldItems.length > 0 && returnButton}
        </section>
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title={t('settle.transferredTitle', { amount, name })}
          description={t('settle.transferredText', { name })}
          confirmLabel={t('settle.transferredConfirm')}
          loading={isSubmitting}
          disabled={disconnected}
          onConfirm={async (e) => {
            e.preventDefault();
            await onTransferred?.();
            setConfirmOpen(false);
          }}
        />
      </div>
    );
  }

  const returnCount = itemsToReturn.length;
  const stillOnSale = runningUntil !== undefined && unsoldItems.length > 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Step 1: hand back */}
        <section className="rounded-xl border bg-background p-4">
          <h3 className="mb-2 flex items-center gap-2 font-semibold">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-xs text-primary">
              1
            </span>
            {t('settle.returnTitle')}
          </h3>
          <ItemsBack name={name} itemsToReturn={itemsToReturn} donations={donations} />
        </section>

        {/* Step 2: pay out */}
        <section className="rounded-xl border bg-background p-4">
          <h3 className="mb-2 flex items-center gap-2 font-semibold">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-xs text-primary">
              2
            </span>
            {t(owes ? 'settle.collectFee' : 'settle.payOut')}
          </h3>
          <SettlementSums vendor={vendor} soldCount={soldCount} percent={commissionPercent} />
        </section>
      </div>

      {notHandedInCount > 0 && (
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t('settle.notHandedIn', { count: notHandedInCount })}
        </p>
      )}

      <Button
        size="lg"
        className="w-full gap-2 md:w-auto"
        onClick={() => setConfirmOpen(true)}
        disabled={isSubmitting || disconnected}
      >
        <Banknote className="h-5 w-5" /> {t('settle.finish')}
      </Button>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('settle.confirmTitle', { name })}
        description={
          <div className="space-y-3">
            <ul className="space-y-2 text-foreground">
              {returnCount > 0 && (
                <li className="flex items-center gap-2">
                  <PackageOpen className="h-4 w-4 text-primary" />
                  {t('settle.returnedItems', { count: returnCount })}
                </li>
              )}
              {donations.length > 0 && (
                <li className="flex items-center gap-2">
                  <Gift className="h-4 w-4 text-primary" />
                  {t('team.settleDonated', { ns: 'leftovers', count: donations.length })}
                </li>
              )}
              <li className="flex items-center gap-2">
                <PayoutIcon className="h-4 w-4 text-primary" />
                {settledText}
              </li>
            </ul>
            {stillOnSale && (
              <Notice
                variant="warning"
                title={t('settle.running', { time: endTime(runningUntil) })}
              >
                {donations.length > 0
                  ? t('team.settleOnSale', { ns: 'leftovers', count: unsoldItems.length })
                  : t('settle.stillOnSale', { count: returnCount })}
              </Notice>
            )}
          </div>
        }
        confirmLabel={isSubmitting ? t('settle.saving') : t('settle.done')}
        loading={isSubmitting}
        disabled={disconnected}
        onConfirm={async (e) => {
          e.preventDefault();
          await onSettle(donations.map((item) => item._id));
          setConfirmOpen(false);
        }}
      />
    </div>
  );
}
