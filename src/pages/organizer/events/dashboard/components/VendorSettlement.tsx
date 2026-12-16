import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { useState } from 'react';
import { Banknote, CheckCircle2, Info, PackageOpen } from 'lucide-react';
import { Button } from '../../../../../components/ui/button';
import { Checkbox } from '../../../../../components/ui/checkbox';
import { Label } from '../../../../../components/ui/label';
import { formatPrice } from '../../../../../lib/utils';
import type { VendorWithCalculations } from '../../../../../lib/api/types';
import { Trans, useTranslation } from 'react-i18next';

const MAX_LISTED_ITEMS = 6;

interface VendorSettlementProps {
  vendor: VendorWithCalculations;
  commissionPercent: number;
  /** Unsold items still at the bazaar; they go back to the seller. */
  itemsToReturn: { _id: string; title: string }[];
  soldCount: number;
  returnedCount: number;
  /** Registered items that were never handed in. */
  notHandedInCount: number;
  isSubmitting: boolean;
  onSettle: () => Promise<void>;
  onUndo: () => Promise<void>;
}

/**
 * Settling a seller at the end of the bazaar: hand back the unsold items, pay out the
 * sales minus commission and intake fee, done. One confirmation for both.
 */
export function VendorSettlement({
  vendor,
  commissionPercent,
  itemsToReturn,
  soldCount,
  returnedCount,
  notHandedInCount,
  isSubmitting,
  onSettle,
  onUndo,
}: VendorSettlementProps) {
  const { t } = useTranslation('organizer');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [undoOpen, setUndoOpen] = useState(false);
  const [moneyBack, setMoneyBack] = useState(false);
  const name = vendor.name ?? t('settle.seller');
  // With an intake fee and few sales the seller pays the bazaar instead
  const owes = vendor.payout < -0.005;
  const amount = formatPrice(Math.abs(vendor.payout));
  const settledText =
    vendor.payout > 0.005
      ? t('settle.paidOut', { amount })
      : owes
        ? t('settle.feeReceived', { amount, name })
        : t('settle.nothing');
  const least = vendor.minCommission ? formatPrice(vendor.minCommission) : undefined;
  const hasMoney = Math.abs(vendor.payout) > 0.005;

  if (vendor.paid) {
    return (
      <div className="space-y-3">
        <div className="flex items-start gap-3 rounded-xl border border-success/40 bg-success-soft p-4 text-success-soft-foreground">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">{t('settle.settled')}</p>
            <p className="text-sm">
              {settledText}
              {returnedCount > 0 && t('settle.returned', { count: returnedCount })}.
            </p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={() => {
            setMoneyBack(false);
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
                {vendor.payout > 0.005 && t('settle.undoTakeBack', { amount, name })}
                {owes && t('settle.undoGiveBack', { amount, name })}
              </p>
              <p>{t('settle.undoReturned')}</p>
            </div>
          }
          confirmLabel={t('settle.undoConfirm')}
          loading={isSubmitting}
          disabled={hasMoney && !moneyBack}
          onConfirm={async (e) => {
            e.preventDefault();
            await onUndo();
            setUndoOpen(false);
          }}
          destructive
        >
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
                  : t('settle.tookBack', { amount, name })}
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
      <div className="flex items-start gap-3 rounded-xl border border-success/40 bg-success-soft p-4 text-success-soft-foreground">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">{t('settle.clear')}</p>
          <p className="text-sm">{t('settle.clearText')}</p>
        </div>
      </div>
    );
  }

  const returnCount = itemsToReturn.length;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        {/* Step 1: hand back */}
        <section className="rounded-xl border bg-background p-4">
          <h3 className="mb-2 flex items-center gap-2 font-semibold">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-xs text-primary">
              1
            </span>
            {t('settle.returnTitle')}
          </h3>
          {returnCount === 0 ? (
            <p className="text-sm text-muted-foreground">{t('settle.nothingToReturn')}</p>
          ) : (
            <>
              <p className="text-sm">
                <Trans
                  i18nKey="settle.goBack"
                  ns="organizer"
                  count={returnCount}
                  values={{ count: returnCount, name }}
                  components={{ b: <b /> }}
                />
              </p>
              <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                {itemsToReturn.slice(0, MAX_LISTED_ITEMS).map((item) => (
                  <li key={item._id} className="flex items-center gap-2">
                    <PackageOpen className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.title}</span>
                  </li>
                ))}
                {returnCount > MAX_LISTED_ITEMS && (
                  <li>{t('settle.more', { count: returnCount - MAX_LISTED_ITEMS })}</li>
                )}
              </ul>
            </>
          )}
        </section>

        {/* Step 2: pay out */}
        <section className="rounded-xl border bg-background p-4">
          <h3 className="mb-2 flex items-center gap-2 font-semibold">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-xs text-primary">
              2
            </span>
            {owes ? t('settle.collectFee') : t('settle.payOut')}
          </h3>
          <dl className="space-y-1 text-sm tabular-nums">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t('settle.sold', { count: soldCount })}</dt>
              <dd className="whitespace-nowrap">{formatPrice(vendor.totalRevenue)} €</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">
                {vendor.feeGroup
                  ? t(least ? 'settle.commissionGroupLeast' : 'settle.commissionGroup', {
                      percent: commissionPercent,
                      least,
                      group: vendor.feeGroup.label,
                    })
                  : t(least ? 'settle.commissionLeast' : 'settle.commission', {
                      percent: commissionPercent,
                      least,
                    })}
              </dt>
              <dd className="whitespace-nowrap">
                {vendor.commission > 0 ? '−' : ''}
                {formatPrice(vendor.commission)} €
              </dd>
            </div>
            {vendor.receivedDirectly > 0.005 && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{t('settle.receivedDirectly')}</dt>
                <dd className="whitespace-nowrap">−{formatPrice(vendor.receivedDirectly)} €</dd>
              </div>
            )}
            {vendor.intakeFee.total > 0 && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">
                  {t('settle.intakeFee', {
                    items: vendor.intakeFee.items,
                    perItem: formatPrice(vendor.intakeFee.perItem),
                  })}
                </dt>
                <dd className="whitespace-nowrap">−{formatPrice(vendor.intakeFee.total)} €</dd>
              </div>
            )}
            {vendor.feeCapCredit > 0 && (
              <div className="flex justify-between gap-3 text-success-soft-foreground">
                <dt>{t('settle.feeCap')}</dt>
                <dd className="whitespace-nowrap">+{formatPrice(vendor.feeCapCredit)} €</dd>
              </div>
            )}
            <div className="flex justify-between gap-3 border-t pt-2 text-base font-bold">
              <dt>{owes ? t('settle.pays', { name }) : t('settle.payout')}</dt>
              <dd className={`whitespace-nowrap ${owes ? 'text-destructive' : 'text-primary'}`}>
                {amount} €
              </dd>
            </div>
          </dl>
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
        disabled={isSubmitting}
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
              <li className="flex items-center gap-2">
                <Banknote className="h-4 w-4 text-primary" />
                {settledText}
              </li>
            </ul>
          </div>
        }
        confirmLabel={isSubmitting ? t('settle.saving') : t('settle.done')}
        loading={isSubmitting}
        onConfirm={async (e) => {
          e.preventDefault();
          await onSettle();
          setConfirmOpen(false);
        }}
      />
    </div>
  );
}
