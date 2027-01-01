import { Notice } from '../../../../../components/ui/notice';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Banknote,
  ChevronDown,
  HandHelping,
  Info,
  Landmark,
  PackageOpen,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../../../../components/ui/button';
import { Checkbox } from '../../../../../components/ui/checkbox';
import { Label } from '../../../../../components/ui/label';
import { Switch } from '../../../../../components/ui/switch';
import { SettlementSums } from '../../../../../components/sellers/SettlementSums';
import { dateLocale } from '../../../../../i18n/format';
import { cn, formatDateTimeDE, formatPrice } from '../../../../../lib/utils';
import { goesByTransfer } from '../../../../../lib/sellerWork';
import { firstOutcome, type Outcome, type Unsold } from '../../../../../lib/unsold';
import type { VendorWithCalculations } from '../../../../../lib/api/types';
import { useTranslation } from 'react-i18next';
import { ItemsBack } from './ItemsBack';
import { ReturnChecklist } from './ReturnChecklist';
import { StickyActionBar } from '../../../../../components/ui/sticky-action-bar';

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

/** What does not simply go back, by product */
export type UnsoldChoice = {
  /** Released as a donation by the seller before */
  donated: string[];
  /** Left as a donation just now */
  left: string[];
  missing: string[];
  /** Was missing and is there after all */
  found: string[];
};

interface VendorSettlementProps {
  vendor: VendorWithCalculations;
  commissionPercent: number;
  /** Unsold items still at the bazaar: back to the seller, or a donation they released (#423) */
  itemsToReturn: Unsold[];
  /** With what each brought in */
  soldItems?: { _id: string; title: string; price: number }[];
  /** The bazaar takes donations */
  takesDonations?: boolean;
  /** Which cash register the money comes from */
  register?: ReactNode;
  /** Several registers and none chosen yet: first say where the money comes from */
  registerMissing?: boolean;
  /** Once it is done: on to the next seller */
  next?: ReactNode;
  soldCount: number;
  returnedCount: number;
  donatedCount?: number;
  /** Registered items that were never handed in. */
  notHandedInCount: number;
  isSubmitting: boolean;
  /** Without a connection nothing can be settled (#492) */
  disconnected?: boolean;
  onSettle: (unsold: UnsoldChoice) => Promise<void>;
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
 * items, pay out the sales minus the fees, one button. By transfer the money comes days
 * later: the items go back on their own, and the page says loudly not to pay in cash.
 */
export function VendorSettlement({
  vendor,
  commissionPercent,
  itemsToReturn: unsoldItems,
  soldItems = [],
  takesDonations = false,
  register,
  registerMissing = false,
  next,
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
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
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
  const settledText =
    vendor.payout > 0.005
      ? t(byTransfer ? 'settle.transferred' : 'settle.paidOut', { amount })
      : owes
        ? t('settle.feeReceived', { amount, name })
        : t('settle.nothing');
  const hasMoney = Math.abs(vendor.payout) > 0.005;

  const returnButton = onReturn && (
    <Button
      // The one thing to do here, unless a file for the bank waits to be booked
      variant={vendor.pendingTransfer || vendor.paid ? 'soft' : 'default'}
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
        <Notice variant="success" title={t('settle.settled')} action={next}>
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
      <Notice variant="success" title={t('settle.clear')} action={next}>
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
              <Button asChild variant="outline" size="sm">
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
          {unsoldItems.length > 0
            ? returnButton
            : // Nothing left at the table; the money follows by bank
              next && <div className="mt-4">{next}</div>}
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

  const stillOnSale = runningUntil !== undefined && unsoldItems.length > 0;
  const outcomeOf = (item: Unsold) => outcomes[item._id] ?? firstOutcome(item);
  const returnCount = unsoldItems.filter((item) => outcomeOf(item) === 'back').length;
  const settle = async () => {
    const chosen = (outcome: Outcome) => unsoldItems.filter((item) => outcomeOf(item) === outcome);
    await onSettle({
      donated: chosen('donated')
        .filter((item) => item.donationReleased)
        .map((item) => item._id),
      left: chosen('donated')
        .filter((item) => !item.donationReleased)
        .map((item) => item._id),
      missing: chosen('missing')
        .filter((item) => !item.missing)
        .map((item) => item._id),
      found: unsoldItems
        .filter((item) => item.missing && outcomeOf(item) !== 'missing')
        .map((item) => item._id),
    });
  };
  const nothingDue = Math.abs(vendor.payout) <= 0.005;
  // What buyers paid the seller at the item is no deduction: the seller has it already
  const takenOff = vendor.totalRevenue - vendor.payout - vendor.receivedDirectly;
  const label = nothingDue
    ? t('settle.finishNothing')
    : t(owes ? 'settle.finishCollect' : 'settle.finishPayOut', { amount });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2 lg:gap-10">
        <section
          className="@container rounded-2xl bg-secondary/60 p-5 dark:bg-card"
          data-testid="settle-amount"
        >
          <h2 className="font-semibold">
            {t(nothingDue ? 'settle.nothing' : owes ? 'settle.collectFee' : 'settle.payOut')}
          </h2>
          <p
            className={cn(
              'whitespace-nowrap font-display text-[min(3.25rem,14cqw)] font-extrabold leading-tight tabular-nums',
              owes ? 'text-destructive' : 'text-primary dark:text-foreground'
            )}
          >
            {amount} €
          </p>
          <p className="text-sm text-muted-foreground">
            {t('settle.madeOf', { count: soldCount, amount: formatPrice(vendor.totalRevenue) })}
            {/* Every seller asks where the rest went */}
            {takenOff > 0.005 && (
              <span className="block">
                {t('settle.takenOff', { amount: formatPrice(takenOff) })}
              </span>
            )}
            {vendor.receivedDirectly > 0.005 && (
              <span className="block">
                {t('settle.hasAlready', { amount: formatPrice(vendor.receivedDirectly) })}
              </span>
            )}
          </p>
          <details className="group mt-4 border-t border-foreground/10 pt-3">
            <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 font-semibold [&::-webkit-details-marker]:hidden">
              <ChevronDown
                aria-hidden
                className="size-4 transition-transform group-open:rotate-180"
              />
              {t('settle.whatSold')}
            </summary>
            <ul className="mb-3 mt-1 divide-y divide-foreground/10 text-sm">
              {soldItems.map((item) => (
                <li key={item._id} className="flex justify-between gap-3 py-1.5">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{item.title}</span>
                  <span className="whitespace-nowrap tabular-nums">
                    {formatPrice(item.price)} €
                  </span>
                </li>
              ))}
            </ul>
            <SettlementSums vendor={vendor} soldCount={soldCount} percent={commissionPercent} />
          </details>
        </section>

        <section className="min-w-0">
          <h2 className="mb-1 text-xl font-extrabold">{t('settle.returnTitle')}</h2>
          {unsoldItems.length === 0 ? (
            <p className="border-y py-4 text-muted-foreground">{t('settle.nothingToReturn')}</p>
          ) : (
            <>
              <p className="mb-3 text-sm text-muted-foreground">{t('settle.tickText')}</p>
              <ReturnChecklist
                items={unsoldItems}
                outcomes={outcomes}
                onChange={(id, outcome) => setOutcomes((all) => ({ ...all, [id]: outcome }))}
                donations={takesDonations}
                disabled={isSubmitting || disconnected}
              />
            </>
          )}
          {notHandedInCount > 0 && (
            <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {t('settle.notHandedIn', { count: notHandedInCount })}
            </p>
          )}
        </section>
      </div>

      <StickyActionBar variant="phone" className="sm:flex-col sm:items-start">
        {!nothingDue && register}
        <Button
          size="lg"
          className="h-auto min-h-12 w-full whitespace-normal text-base sm:w-auto sm:px-8"
          loading={isSubmitting && !confirmOpen}
          onClick={() => (stillOnSale ? setConfirmOpen(true) : void settle())}
          disabled={isSubmitting || disconnected || (registerMissing && !nothingDue)}
        >
          {!isSubmitting && <Banknote className="h-5 w-5" />} {label}
        </Button>
      </StickyActionBar>

      {/* Afterwards it can be taken back; only what is still on sale asks first */}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('settle.confirmTitle', { name })}
        description={
          stillOnSale && (
            <Notice variant="warning" title={t('settle.running', { time: endTime(runningUntil) })}>
              {returnCount < unsoldItems.length
                ? t('team.settleOnSale', { ns: 'leftovers', count: unsoldItems.length })
                : t('settle.stillOnSale', { count: returnCount })}
            </Notice>
          )
        }
        confirmLabel={isSubmitting ? t('settle.saving') : label}
        loading={isSubmitting}
        disabled={disconnected}
        onConfirm={async (e) => {
          e.preventDefault();
          await settle();
          setConfirmOpen(false);
        }}
      />
    </div>
  );
}
