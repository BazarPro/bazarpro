import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useChange } from '../../hooks/useChange';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { CashRegisterSummary, Id } from '../../lib/api/types';
import { parseAmount } from '../../lib/amountText';
import { formatPrice } from '../../lib/utils';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { InfoTip } from '../ui/info-tip';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

/** Name and change money of a register, new or known */
export function RegisterEditDialog({
  eventId,
  register,
  suggestedName,
  onClose,
}: {
  eventId: Id<'events'>;
  register?: CashRegisterSummary;
  suggestedName: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('organizer');
  const id = useId();
  const save = useMutation(api.cashRegisters.save);
  const remove = useMutation(api.cashRegisters.remove);
  const { run, busy } = useChange();
  const [name, setName] = useState(register?.name ?? suggestedName);
  const [float, setFloat] = useState(register ? formatPrice(register.openingFloat) : '');
  const amount = float.trim() ? parseAmount(float) : 0;
  const valid = amount !== null && amount >= 0;
  // The backend refuses it once something is booked there
  const unused =
    !!register &&
    register.purchases === 0 &&
    [register.cash, register.card, register.paidOut, register.fees].every(
      (value) => Math.abs(value) < 0.005
    );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t(register ? 'registers.edit' : 'registers.add')}</DialogTitle>
        </DialogHeader>
        <form
          id={`${id}-form`}
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid || !name.trim()) return;
            void run(
              () =>
                save({
                  eventId,
                  ...(register && { registerId: register._id }),
                  name: name.trim(),
                  openingFloat: amount,
                }),
              t('registers.saved')
            ).then((done) => done && onClose());
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-name`}>{t('registers.name')}</Label>
            <Input
              id={`${id}-name`}
              value={name}
              maxLength={40}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <span className="flex items-center gap-1">
              <Label htmlFor={`${id}-float`}>{t('registers.float')}</Label>
              <InfoTip>{t('registers.floatInfo')}</InfoTip>
            </span>
            <Input
              id={`${id}-float`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,00"
              className="w-36 text-right tabular-nums"
              aria-invalid={!valid || undefined}
              value={float}
              onChange={(event) => setFloat(event.target.value)}
            />
          </div>
        </form>
        <DialogFooter>
          {unused && (
            <Button
              variant="danger"
              className="sm:mr-auto"
              disabled={busy}
              onClick={() =>
                void run(
                  () => remove({ eventId, registerId: register._id }),
                  t('registers.removed')
                ).then((done) => done && onClose())
              }
            >
              {t('registers.remove')}
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            {t('registers.cancel')}
          </Button>
          <Button
            type="submit"
            form={`${id}-form`}
            disabled={!valid || !name.trim() || busy}
            loading={busy}
          >
            {t('registers.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
