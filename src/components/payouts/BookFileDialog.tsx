import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useChange } from '../../hooks/useChange';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Id, TransferFile } from '../../lib/api/types';
import { formatDateTimeDE, formatPrice } from '../../lib/utils';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Figures } from './Figures';

/**
 * The bank carried a file out: everyone in it is settled. Whose transfer came back is unticked
 * and open again; whose payout changed since cannot be booked with it.
 */
export function BookFileDialog({
  eventId,
  file,
  onClose,
}: {
  eventId: Id<'events'>;
  file: TransferFile;
  onClose: () => void;
}) {
  const { t } = useTranslation('organizer');
  const book = useMutation(api.payouts.bookFile);
  const { run, busy } = useChange();
  const [failed, setFailed] = useState<ReadonlySet<Id<'users'>>>(new Set());
  const open = file.payments.filter((payment) => payment.state === 'open');
  const booked = open.filter(
    (payment) => !failed.has(payment.sellerId) && payment.payoutNow === undefined
  );
  const total = booked.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0) / 100;

  const save = () =>
    run(async () => {
      const { booked, changed } = await book({
        eventId,
        fileId: file._id,
        ...(failed.size > 0 && { notTransferred: [...failed] }),
      });
      toast.success(t('transfers.booked', { count: booked }), {
        description: changed > 0 ? t('transfers.bookedChanged', { count: changed }) : undefined,
      });
      onClose();
    });

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t('transfers.bookTitle', { time: formatDateTimeDE(file.createdAt) })}
          </DialogTitle>
          <DialogDescription>{t('transfers.bookText')}</DialogDescription>
        </DialogHeader>
        <Figures
          count={t('payouts.transfer.count', { count: booked.length })}
          total={`${formatPrice(total)} €`}
        />
        <fieldset disabled={busy} className="space-y-2">
          <legend className="text-sm font-medium">{t('transfers.bookWho')}</legend>
          <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
            {open.map((payment) => {
              const changed = payment.payoutNow !== undefined;
              const id = `book-${payment.sellerId}`;
              return (
                <li key={payment.sellerId} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                  <Checkbox
                    id={id}
                    className="size-5"
                    disabled={changed}
                    checked={!changed && !failed.has(payment.sellerId)}
                    onCheckedChange={(checked) =>
                      setFailed((all) => {
                        const next = new Set(all);
                        if (checked) next.delete(payment.sellerId);
                        else next.add(payment.sellerId);
                        return next;
                      })
                    }
                  />
                  <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer wrap-anywhere">
                    {payment.sellerNumber !== undefined &&
                      `${t('cash.sellerNumber', { number: payment.sellerNumber })} · `}
                    {payment.name}
                    {changed && (
                      <span className="block text-xs text-warning-soft-foreground">
                        {t('transfers.payoutNow', { amount: formatPrice(payment.payoutNow!) })}
                      </span>
                    )}
                  </label>
                  <span className="whitespace-nowrap tabular-nums">
                    {formatPrice(payment.amount)} €
                  </span>
                </li>
              );
            })}
          </ul>
        </fieldset>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t('actions.cancel', { ns: 'common' })}
          </Button>
          <Button
            loading={busy}
            disabled={busy || (booked.length === 0 && failed.size === 0)}
            onClick={() => void save()}
          >
            {t('transfers.bookConfirm', { count: booked.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
