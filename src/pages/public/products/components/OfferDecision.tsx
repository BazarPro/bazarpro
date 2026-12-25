import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '../../../../components/ui/button';
import { ConfirmDialog } from '../../../../components/ui/confirm-dialog';
import { FieldError } from '../../../../components/ui/field-error';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import { amountText, amountValue } from '../../../../lib/amountText';
import { api } from '../../../../lib/api/functions';
import { useMutation } from '../../../../lib/api/react';
import type { FunctionReturnType } from '../../../../lib/api/types';
import { getUserFacingErrorMessage } from '../../../../lib/errors';
import { formatPrice } from '../../../../lib/utils';

type OfferView = FunctionReturnType<typeof api.offers.getOffersForProduct>[number];
type Decision = 'accept' | 'counter' | 'reject';

/**
 * Accept, decline or accept at another price (#494). Each asks first, as the buyer gets a
 * mail right away and a slip of the finger could not be taken back.
 */
export function OfferDecision({
  offer,
  price,
  hasOthers,
}: {
  offer: OfferView;
  /** What the item costs now; another price lies below it */
  price: number;
  /** Other open offers, declined with the accepted one */
  hasOthers: boolean;
}) {
  const { t } = useTranslation('product');
  const respond = useMutation(api.offers.respondToOffer);
  const [open, setOpen] = useState(false);
  const [decision, setDecision] = useState<Decision>('accept');
  const [typed, setTyped] = useState('');
  const [saving, setSaving] = useState(false);

  const values = { name: offer.buyerName, amount: formatPrice(offer.amount) };
  const amount = amountValue(typed);
  const inRange = amount > offer.amount && amount < price;
  // Between "30,00" and "30,01" there is nothing to choose
  const canCounter = price - offer.amount > 0.015;
  const fieldId = `counter-${offer._id}`;

  const ask = (next: Decision) => {
    setDecision(next);
    setTyped('');
    setOpen(true);
  };

  const confirm = async () => {
    setSaving(true);
    try {
      await respond({
        offerId: offer._id,
        accept: decision !== 'reject',
        ...(decision === 'counter' ? { amount } : {}),
      });
      toast.success(
        t(decision === 'reject' ? 'sellerOffers.rejectedToast' : 'sellerOffers.acceptedToast')
      );
      setOpen(false);
    } catch (error) {
      toast.error(t('offer.error'), { description: getUserFacingErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" onClick={() => ask('accept')}>
        <Check className="h-4 w-4" />
        {t('sellerOffers.accept')}
      </Button>
      {canCounter && (
        <Button size="sm" variant="outline" onClick={() => ask('counter')}>
          {t('sellerOffers.counter')}
        </Button>
      )}
      <Button size="sm" variant="outline" onClick={() => ask('reject')}>
        <X className="h-4 w-4" />
        {t('sellerOffers.reject')}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t(`sellerOffers.${decision}Title`, values)}
        description={
          <>
            {t(`sellerOffers.${decision}Text`, values)}
            {decision !== 'reject' && hasOthers && ` ${t('sellerOffers.acceptOthers')}`}
          </>
        }
        confirmLabel={t(
          decision === 'counter' ? 'sellerOffers.counterConfirm' : `sellerOffers.${decision}`
        )}
        onConfirm={(event) => {
          event.preventDefault();
          void confirm();
        }}
        loading={saving}
        disabled={decision === 'counter' && !inRange}
        destructive={decision === 'reject'}
      >
        {decision === 'counter' && (
          <div className="space-y-2">
            <Label htmlFor={fieldId}>{t('sellerOffers.counterPrice')}</Label>
            <Input
              id={fieldId}
              inputMode="decimal"
              autoComplete="off"
              value={typed}
              aria-invalid={typed !== '' && !inRange}
              aria-describedby={`${fieldId}-range`}
              onChange={(event) => {
                const next = amountText(event.target.value);
                if (next !== null) setTyped(next);
              }}
            />
            {typed !== '' && !inRange ? (
              <FieldError id={`${fieldId}-range`}>
                {t('sellerOffers.counterRange', { from: values.amount, to: formatPrice(price) })}
              </FieldError>
            ) : (
              <p id={`${fieldId}-range`} className="text-xs text-muted-foreground">
                {t('sellerOffers.counterRange', { from: values.amount, to: formatPrice(price) })}
              </p>
            )}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
