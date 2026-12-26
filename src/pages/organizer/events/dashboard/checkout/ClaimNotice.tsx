import { HandCoins, Hourglass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../../../components/ui/button';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { Notice } from '../../../../../components/ui/notice';
import type { Claim } from '../../../../../lib/checkout';
import { formatPrice } from '../../../../../lib/utils';
import { useClaimQuestion } from './useClaimQuestion';

/** An item promised to somebody: sold to them, or after a second question to somebody else. */
export function ClaimNotice({
  claim,
  title,
  onBuyer,
  onDespite,
  returnFocus,
}: {
  claim: Claim;
  title: string;
  /** The buyer is the person it is promised to */
  onBuyer: () => void;
  onDespite: () => void;
  /** With a hand scanner: where the focus goes after a question */
  returnFocus?: () => void;
}) {
  const { t } = useTranslation('organizer', { keyPrefix: 'checkout.claim' });
  const question = useClaimQuestion()(claim);
  const { name } = claim;
  const agreed = claim.kind === 'agreed';
  // Not confirmed yet: nobody at the desk can be that person
  const pending = claim.kind === 'reservation' && claim.number === undefined;
  return (
    <Notice variant="warning" icon={agreed ? HandCoins : Hourglass} data-testid="checkout-claim">
      <p className="font-medium">{question}</p>
      <div className="mt-2 flex flex-wrap gap-2 text-foreground">
        {!pending && (
          <Button
            size="sm"
            onClick={() => {
              onBuyer();
              returnFocus?.();
            }}
          >
            {agreed
              ? t('yesPrice', { price: formatPrice(claim.price) })
              : t('yesReservation', { number: claim.number })}
          </Button>
        )}
        <ConfirmDialog
          trigger={
            <Button size="sm" variant="outline">
              {t('no')}
            </Button>
          }
          title={t('despiteTitle')}
          description={
            agreed
              ? t('despiteAgreed', { title, name, price: formatPrice(claim.price) })
              : t(pending ? 'despitePending' : 'despiteHeld', { title, name })
          }
          confirmLabel={t('despiteConfirm')}
          destructive
          onConfirm={onDespite}
          onCloseAutoFocus={(event) => {
            if (!returnFocus) return;
            event.preventDefault();
            returnFocus();
          }}
        />
      </div>
    </Notice>
  );
}
