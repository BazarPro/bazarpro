import { useState } from 'react';
import { Coins, Landmark } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useChange } from '../../hooks/useChange';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Id, PayoutMethod, VendorWithCalculations } from '../../lib/api/types';
import { useCashRegister } from '../../lib/cashRegister';
import { useDisconnected } from '../../lib/offlineMode';
import { formatPrice } from '../../lib/utils';
import { RegisterSelect } from '../registers/RegisterSelect';
import { Button } from '../ui/button';
import { ConfirmDialog } from '../ui/confirm-dialog';
import { Notice } from '../ui/notice';

/** Bazaars where the item fee is paid when handing in: collecting it, and that it was paid */
export function PrepaidFee({
  eventId,
  vendor,
}: {
  eventId: Id<'events'>;
  vendor: VendorWithCalculations;
}) {
  const { t } = useTranslation('organizer');
  const collect = useMutation(api.feePayments.collect);
  const undo = useMutation(api.feePayments.undo);
  const disconnected = useDisconnected();
  const { run, busy } = useChange();
  const [undoOpen, setUndoOpen] = useState(false);
  const due = vendor.prepaidFeeDue ?? 0;
  const paid = vendor.prepaidFee ?? 0;
  const { registerId, several } = useCashRegister(eventId, {
    enabled: due > 0.005,
    use: 'payout',
  });
  const blocked = busy || disconnected;

  const onCollect = (method: PayoutMethod) =>
    void run(
      () =>
        collect({
          eventId,
          sellerId: vendor._id,
          amount: due,
          method,
          ...(method === 'cash' && registerId && { registerId }),
        }),
      t('prepaid.saved')
    );

  return (
    <>
      {due > 0.005 && !vendor.paid && (
        <Notice
          variant="warning"
          icon={Coins}
          title={t('prepaid.title', {
            amount: formatPrice(due),
          })}
          data-testid="prepaid-fee"
          action={
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={blocked || (several && !registerId)}
                onClick={() => onCollect('cash')}
              >
                <Coins className="h-4 w-4" /> {t('prepaid.cash')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={blocked}
                onClick={() => onCollect('transfer')}
              >
                <Landmark className="h-4 w-4" /> {t('prepaid.transfer')}
              </Button>
            </>
          }
        >
          {t('prepaid.text')}
          <RegisterSelect eventId={eventId} collecting className="mt-2" />
        </Notice>
      )}
      {paid > 0.005 && (
        <Notice
          variant="success"
          title={t('prepaid.done', { amount: formatPrice(paid) })}
          action={
            !vendor.paid && (
              <Button
                size="sm"
                variant="ghost"
                disabled={blocked}
                onClick={() => setUndoOpen(true)}
              >
                {t('prepaid.undo')}
              </Button>
            )
          }
        />
      )}
      <ConfirmDialog
        open={undoOpen}
        onOpenChange={setUndoOpen}
        title={t('prepaid.undoTitle')}
        description={t('prepaid.undoText', { amount: formatPrice(paid) })}
        confirmLabel={t('prepaid.undo')}
        destructive
        loading={busy}
        onConfirm={(e) => {
          e.preventDefault();
          void run(() => undo({ eventId, sellerId: vendor._id }), t('prepaid.undone')).then(
            (done) => done && setUndoOpen(false)
          );
        }}
      />
    </>
  );
}
