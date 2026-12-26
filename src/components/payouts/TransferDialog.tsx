import { useState, type ReactNode } from 'react';
import { ChevronDown, FileDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { BankAccount, Id, Payout, PayoutOverview } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import {
  changedSinceFile,
  openCashPayouts,
  openTransfers,
  paidPayouts,
  type PayoutSelection,
} from '../../lib/payouts';
import { fileSlug } from '../../lib/pdfTable';
import { saveFile } from '../../lib/saveFile';
import { formatDateTimeDE, formatPrice } from '../../lib/utils';
import { useNowPassing } from '../../hooks/useNowPassing';
import { isAccountComplete, plainIban } from '../../shared/iban';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { InfoTip } from '../ui/info-tip';
import { Label } from '../ui/label';
import { Notice } from '../ui/notice';
import { Switch } from '../ui/switch';
import { BankAccountFields } from './BankAccountFields';
import { Figures } from './Figures';
import { UndecidedNotice } from './UndecidedNotice';

function Fold({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <details className="group py-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-sm text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <ChevronDown
          aria-hidden
          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="pt-2">{children}</div>
    </details>
  );
}

/** Name, account or what became of it, and the amount, one seller per row. */
function PayoutRows({
  selection,
  detail,
}: {
  selection: PayoutSelection;
  detail: (payout: Payout) => string | undefined;
}) {
  const { t } = useTranslation('organizer');
  return (
    <ul className="max-h-64 divide-y overflow-y-auto text-sm">
      {selection.payouts.map((payout) => (
        <li key={payout.sellerId} className="flex items-baseline justify-between gap-3 py-2">
          <span className="min-w-0">
            {payout.sellerNumber !== undefined &&
              `${t('cash.sellerNumber', { number: payout.sellerNumber })} · `}
            {payout.holder ?? payout.name}
            {detail(payout) && (
              <span className="block text-xs text-muted-foreground tabular-nums">
                {detail(payout)}
              </span>
            )}
          </span>
          <span className="whitespace-nowrap tabular-nums">{formatPrice(payout.amount)} €</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The file for the organizer's online banking (#421): who is in it and who is not, the
 * account the money goes out from, and the files made before. It pays nobody.
 */
export function TransferDialog({
  eventId,
  overview,
  open,
  onOpenChange,
}: {
  eventId: Id<'events'>;
  overview: PayoutOverview;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('organizer');
  const exportTransfers = useMutation(api.payouts.exportTransfers);
  const [again, setAgain] = useState(false);
  const [payer, setPayer] = useState<BankAccount>({ holder: '', iban: '' });
  const [changePayer, setChangePayer] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const now = useNowPassing([overview.endDate]);

  const over = overview.endDate <= now;
  const selection = openTransfers(overview, again);
  const all = openTransfers(overview, true);
  const inFile = all.payouts.filter((payout) => payout.inFile).length;
  const cash = openCashPayouts(overview);
  const paid = paidPayouts(overview);
  const changed = changedSinceFile(overview);
  const asksPayer = !overview.payer || changePayer;
  const amount = (value: PayoutSelection) => `${formatPrice(value.total)} €`;

  const download = async () => {
    if (asksPayer && !isAccountComplete(payer)) {
      setShowErrors(true);
      return;
    }
    setBusy(true);
    try {
      const file = await exportTransfers({
        eventId,
        payer: asksPayer ? { holder: payer.holder.trim(), iban: plainIban(payer.iban) } : undefined,
        again,
        // Refused when somebody was paid or changed the choice meanwhile
        payments: selection.count,
        total: selection.total,
      });
      await saveFile(
        new Blob([file.xml], { type: 'application/xml' }),
        `${fileSlug(t('payouts.transfer.fileName'), overview.title)}-${file.messageId}.xml`
      );
      setDone(true);
      setAgain(false);
      setChangePayer(false);
      setPayer({ holder: '', iban: '' });
    } catch (error) {
      toast.error(t('payouts.transfer.failed'), {
        description: getUserFacingErrorMessage(error),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setDone(false);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('payouts.transfer.title')}</DialogTitle>
          <DialogDescription>{t('payouts.transfer.text')}</DialogDescription>
        </DialogHeader>

        {done && (
          <Notice variant="success" role="status" title={t('payouts.transfer.done')}>
            {t('payouts.transfer.doneText')}
          </Notice>
        )}
        {!over && (
          <Notice>
            {t('payouts.transfer.notOver', { time: formatDateTimeDE(overview.endDate) })}
          </Notice>
        )}

        <Figures
          count={t('payouts.transfer.count', { count: selection.count })}
          total={amount(selection)}
        >
          {selection.count === 0 && inFile > 0 && t('payouts.transfer.allInFile')}
        </Figures>

        <UndecidedNotice eventId={eventId} overview={overview} />

        {changed.length > 0 && (
          <Notice variant="warning" title={t('payouts.transfer.changed')}>
            <ul className="tabular-nums">
              {changed.map((payout) => (
                <li key={payout.sellerId}>
                  {t('payouts.transfer.changedSeller', {
                    seller:
                      payout.sellerNumber !== undefined
                        ? t('cash.sellerNumber', { number: payout.sellerNumber })
                        : payout.name,
                    before: formatPrice(payout.exportedAmount!),
                    now: formatPrice(payout.amount),
                  })}
                </li>
              ))}
            </ul>
            <p className="mt-1">{t('payouts.transfer.changedText')}</p>
          </Notice>
        )}

        {overview.mayExport && inFile > 0 && (
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1 leading-snug">
              <Label
                htmlFor="payout-again"
                className="inline cursor-pointer font-normal leading-snug"
              >
                {t('payouts.transfer.again', { count: inFile })}
              </Label>{' '}
              <InfoTip className="-my-1">{t('payouts.transfer.againInfo')}</InfoTip>
            </div>
            <Switch
              id="payout-again"
              checked={again}
              onCheckedChange={(checked) => setAgain(!!checked)}
              disabled={busy}
            />
          </div>
        )}

        {overview.mayExport ? (
          <section className="space-y-3" aria-label={t('payouts.transfer.payer')}>
            <h3 className="flex items-center gap-1 text-sm font-semibold">
              {t('payouts.transfer.payer')}
              <InfoTip>{t('payouts.transfer.payerInfo')}</InfoTip>
            </h3>
            {asksPayer ? (
              <BankAccountFields
                value={payer}
                onChange={setPayer}
                showErrors={showErrors}
                disabled={busy}
              />
            ) : (
              <div className="flex items-center justify-between gap-3 text-sm">
                <p className="min-w-0 tabular-nums">
                  {overview.payer?.holder}
                  <span className="block text-muted-foreground">{overview.payer?.iban}</span>
                </p>
                <Button variant="outline" size="sm" onClick={() => setChangePayer(true)}>
                  {t('payouts.choice.change')}
                </Button>
              </div>
            )}
          </section>
        ) : (
          <Notice>{t('payouts.transfer.organizerOnly')}</Notice>
        )}

        <div className="divide-y border-y empty:hidden">
          {selection.count > 0 && (
            <Fold title={t('payouts.transfer.recipients', { count: selection.count })}>
              <PayoutRows selection={selection} detail={(payout) => payout.iban} />
            </Fold>
          )}
          {cash.count > 0 && (
            <Fold title={t('payouts.transfer.cash', { count: cash.count, amount: amount(cash) })}>
              <PayoutRows selection={cash} detail={() => undefined} />
            </Fold>
          )}
          {paid.count > 0 && (
            <Fold title={t('payouts.transfer.paid', { count: paid.count, amount: amount(paid) })}>
              <PayoutRows
                selection={paid}
                detail={(payout) =>
                  t(payout.paidByTransfer ? 'payouts.byTransfer' : 'payouts.inCash')
                }
              />
            </Fold>
          )}
          {overview.exports.length > 0 && (
            <Fold title={t('payouts.transfer.files', { count: overview.exports.length })}>
              <ul className="space-y-2 text-sm" data-testid="payout-exports">
                {overview.exports.map((file) => (
                  <li key={file._id} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0">
                      {formatDateTimeDE(file.createdAt)}
                      <span className="block text-xs text-muted-foreground">
                        {[
                          file.createdBy,
                          t('payouts.transfer.count', { count: file.payments }),
                          file.messageId,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    <span className="whitespace-nowrap tabular-nums">
                      {formatPrice(file.total)} €
                    </span>
                  </li>
                ))}
              </ul>
            </Fold>
          )}
        </div>

        {overview.mayExport && (
          <DialogFooter>
            <Button
              className="h-auto min-h-10 whitespace-normal"
              disabled={busy || !over || selection.count === 0}
              onClick={download}
            >
              <FileDown /> {t(busy ? 'payouts.transfer.creating' : 'payouts.transfer.download')}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
