import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery } from '../../../../lib/api/react';
import { toast } from 'sonner';
import { HandCoins } from 'lucide-react';
import { api } from '../../../../lib/api/functions';
import type { Id } from '../../../../lib/api/types';
import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import { Textarea } from '../../../../components/ui/text-area';
import { Badge } from '../../../../components/ui/badge';
import { TEXT_LIMITS } from '../../../../shared/textLimits';
import { formatPrice } from '../../../../lib/utils';
import { getUserFacingErrorMessage } from '../../../../lib/errors';
import { loginPath } from '../../../../lib/loginRedirect';
import { Trans, useTranslation } from 'react-i18next';

interface PublicProductOfferProps {
  productId: Id<'products'>;
  currentPrice: number;
  eventTitle: string;
  isLoggedIn: boolean;
}

const STATUS_VARIANT = {
  pending: 'secondary',
  accepted: 'default',
  rejected: 'destructive',
  withdrawn: 'outline',
  redeemed: 'default',
} as const;

/** Buyer side of online price offers: send, update or withdraw an offer. */
export function PublicProductOffer({
  productId,
  currentPrice,
  eventTitle,
  isLoggedIn,
}: PublicProductOfferProps) {
  const { t } = useTranslation('product');
  const location = useLocation();
  const myOffer = useQuery(api.offers.getMyOfferForProduct, isLoggedIn ? { productId } : 'skip');
  // A new or changed offer would be refused then
  const agreedWithOther = !!useQuery(
    api.offers.isAgreedWithOther,
    isLoggedIn ? { productId } : 'skip'
  );
  const makeOffer = useMutation(api.offers.makeOffer);
  const withdrawOffer = useMutation(api.offers.withdrawOffer);
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  // At the cash desk the agreed price belongs to a person (#474)
  const viewer = useQuery(api.users.viewer, isLoggedIn ? {} : 'skip');
  const asksName = !!viewer && !(viewer.firstName || viewer.lastName || viewer.name)?.trim();
  const [name, setName] = useState('');

  const submit = async () => {
    const value = Number(amount.replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0) {
      toast.error(t('offer.invalidAmount'));
      return;
    }
    if (asksName && !name.trim()) {
      toast.error(t('offer.nameMissing'));
      return;
    }
    setIsSaving(true);
    try {
      await makeOffer({
        productId,
        amount: value,
        message: message || undefined,
        name: asksName ? name.trim() : undefined,
      });
      toast.success(t('offer.sent'));
      setShowForm(false);
      setAmount('');
      setMessage('');
    } catch (error) {
      toast.error(t('offer.sendFailed'), {
        description: getUserFacingErrorMessage(error),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const withdraw = async () => {
    if (!myOffer) return;
    try {
      await withdrawOffer({ offerId: myOffer._id });
      toast.success(t('offer.withdrawnToast'));
    } catch (error) {
      toast.error(t('offer.error'), { description: getUserFacingErrorMessage(error) });
    }
  };

  const isOpen = myOffer?.status === 'pending' || myOffer?.status === 'accepted';
  const canOfferAgain = !myOffer || myOffer.status === 'rejected' || myOffer.status === 'withdrawn';

  return (
    <div className="space-y-3 border-t pt-5">
      <div className="flex items-center gap-2">
        <HandCoins className="h-4 w-4 text-primary" />
        <h3 className="font-semibold">{t('offer.title')}</h3>
      </div>

      {!isLoggedIn ? (
        <p className="text-sm text-muted-foreground">
          <Trans
            i18nKey="offer.loginToOffer"
            ns="product"
            components={{
              login: (
                <Link
                  to={loginPath(location.pathname + location.search)}
                  className="text-primary underline"
                />
              ),
            }}
          />
        </p>
      ) : (
        <>
          {myOffer && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted p-3">
              <div className="text-sm">
                <Trans
                  i18nKey={myOffer.proposedAmount === undefined ? 'offer.yours' : 'offer.agreed'}
                  ns="product"
                  values={{ amount: formatPrice(myOffer.amount) }}
                  components={{ b: <b /> }}
                />
              </div>
              <Badge variant={STATUS_VARIANT[myOffer.status]}>{t(`offer.${myOffer.status}`)}</Badge>
            </div>
          )}
          {myOffer?.status === 'accepted' && myOffer.proposedAmount !== undefined && (
            <p className="text-sm">
              {t('offer.countered', {
                proposed: formatPrice(myOffer.proposedAmount),
                amount: formatPrice(myOffer.amount),
              })}
            </p>
          )}
          {myOffer?.status === 'accepted' && (
            <>
              {myOffer.code && (
                <p className="flex items-baseline justify-between gap-3 rounded-lg border border-primary/25 bg-primary/[0.06] px-3 py-2 dark:bg-primary/10">
                  <span className="text-sm">{t('offer.code')}</span>
                  <strong className="font-display text-2xl tabular-nums tracking-widest">
                    {myOffer.code}
                  </strong>
                </p>
              )}
              <p className="text-sm text-muted-foreground">
                {t('offer.payOnSite', { event: eventTitle })}
              </p>
            </>
          )}

          {agreedWithOther && (
            <p className="text-sm text-muted-foreground">{t('offer.agreedWithOther')}</p>
          )}

          {!agreedWithOther &&
          (showForm || (canOfferAgain && !myOffer)) &&
          myOffer?.status !== 'accepted' ? (
            <div className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="offer-amount">
                  {t('offer.yourPrice', { price: formatPrice(currentPrice) })}
                </Label>
                <Input
                  id="offer-amount"
                  inputMode="decimal"
                  placeholder={t('offer.placeholder')}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              {asksName && (
                <div className="space-y-2">
                  <Label htmlFor="offer-name">{t('offer.name')}</Label>
                  <Input
                    id="offer-name"
                    autoComplete="name"
                    maxLength={TEXT_LIMITS.personName}
                    value={name}
                    aria-describedby="offer-name-hint"
                    onChange={(e) => setName(e.target.value)}
                  />
                  <p id="offer-name-hint" className="text-xs text-muted-foreground">
                    {t('offer.nameHint')}
                  </p>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="offer-message">{t('offer.message')}</Label>
                <Textarea
                  id="offer-message"
                  maxLength={300}
                  rows={2}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </div>
              <Button
                loading={isSaving}
                className="w-full"
                onClick={submit}
                disabled={isSaving || !amount}
              >
                {isSaving ? t('offer.sending') : t('offer.send')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              {myOffer?.status === 'pending' && !agreedWithOther && (
                <Button variant="outline" className="flex-1" onClick={() => setShowForm(true)}>
                  {t('offer.change')}
                </Button>
              )}
              {canOfferAgain && !agreedWithOther && (
                <Button variant="outline" className="flex-1" onClick={() => setShowForm(true)}>
                  {t('offer.again')}
                </Button>
              )}
              {isOpen && (
                <Button variant="ghost" className="flex-1" onClick={withdraw}>
                  {t('offer.withdraw')}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
