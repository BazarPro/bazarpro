import { useId, useState } from 'react';
import { Banknote, CircleHelp, Landmark } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Id, SellerPayoutChoice as Choice } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { useDisconnected } from '../../lib/offlineMode';
import { formatDateTimeDE, formatPrice } from '../../lib/utils';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Label } from '../ui/label';
import { Notice } from '../ui/notice';
import { Switch } from '../ui/switch';
import { PayoutChoiceForm, type PayoutChoice } from './PayoutChoiceForm';

/** How a seller gets the money, for the team while settling; it can note or change it. */
export function SellerPayoutChoice({
  eventId,
  sellerId,
  name,
  choice,
  pending,
}: {
  eventId: Id<'events'>;
  sellerId: Id<'users'>;
  name: string;
  choice: Choice;
  /** The money is in a file for the bank: only with the word that it is not carried out */
  pending?: { exportedAt: number; amount: number };
}) {
  const { t } = useTranslation('organizer');
  const save = useMutation(api.payouts.setForSeller);
  const disconnected = useDisconnected();
  const [open, setOpen] = useState(false);
  const [notTransferred, setNotTransferred] = useState(false);
  const stopId = useId();
  const { method, holder, iban, exportedAt, exportedAmount, notedBy } = choice;
  const Icon = !method ? CircleHelp : method === 'cash' ? Banknote : Landmark;

  const onSave = async (next: PayoutChoice) => {
    try {
      await save({ eventId, sellerId, ...next, ...(pending && { notTransferred: true }) });
      toast.success(t('payouts.choice.saved'));
      setOpen(false);
    } catch (error) {
      toast.error(t('payouts.choice.failed'), { description: getUserFacingErrorMessage(error) });
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 rounded-xl border bg-background p-4 text-sm">
        <div className="flex min-w-0 items-start gap-3">
          <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div className="min-w-0">
            <p className="font-medium">{t(`payouts.choice.${method ?? 'open'}`)}</p>
            {method !== 'cash' && (
              <p className="break-words text-muted-foreground tabular-nums">
                {!method
                  ? t('payouts.choice.openText')
                  : iban
                    ? `${holder} · ${iban}`
                    : t('payouts.choice.unreadable')}
              </p>
            )}
            {notedBy && (
              <p className="break-words text-xs text-muted-foreground">
                {t('payouts.choice.notedBy', { name: notedBy })}
              </p>
            )}
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={disconnected}
          onClick={() => {
            setNotTransferred(false);
            setOpen(true);
          }}
        >
          {t(method ? 'payouts.choice.change' : 'payouts.choice.set')}
        </Button>
      </div>
      {/* A pending one has its own, louder place in the settlement */}
      {exportedAt !== undefined && !pending && (
        <Notice variant={method === 'cash' ? 'warning' : 'default'}>
          {t(method === 'cash' ? 'payouts.choice.exportedCash' : 'payouts.choice.exported', {
            time: formatDateTimeDE(exportedAt),
            amount: formatPrice(exportedAmount ?? 0),
          })}
        </Notice>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('payouts.choice.dialogTitle', { name })}</DialogTitle>
            <DialogDescription>{t('payouts.choice.dialogText')}</DialogDescription>
          </DialogHeader>
          {pending && (
            <Notice variant="warning" title={t('payouts.choice.pendingTitle')}>
              <p>
                {t('payouts.choice.pendingText', {
                  time: formatDateTimeDE(pending.exportedAt),
                  amount: formatPrice(pending.amount),
                })}
              </p>
              <div className="mt-3 flex items-center justify-between gap-3 text-foreground">
                <Label htmlFor={stopId} className="cursor-pointer leading-snug">
                  {t('payouts.choice.notTransferred')}
                </Label>
                <Switch
                  id={stopId}
                  checked={notTransferred}
                  onCheckedChange={(checked) => setNotTransferred(!!checked)}
                />
              </div>
            </Notice>
          )}
          <PayoutChoiceForm
            blocked={!!pending && !notTransferred}
            method={method}
            // The team sees only the end of the IBAN, so a new one is typed in full
            account={{ holder: holder ?? name, iban: '' }}
            onSave={onSave}
            onCancel={() => setOpen(false)}
            label={t('payouts.choice.dialogTitle', { name })}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
