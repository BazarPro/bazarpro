import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Id, PayoutOverview } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { undecidedPayouts } from '../../lib/payouts';
import { sellerPath } from '../../lib/sellerPath';
import { formatPrice } from '../../lib/utils';
import { Button } from '../ui/button';
import { Notice } from '../ui/notice';

/** So many names are listed before the rest folds away */
const SHOWN = 5;

/**
 * Sellers who are neither in the file nor on the cash printouts, because it is not known how
 * they want their money: who they are, and cash for all of them with one click.
 */
export function UndecidedNotice({
  eventId,
  overview,
}: {
  eventId: Id<'events'>;
  overview: PayoutOverview;
}) {
  const { t } = useTranslation('organizer');
  const payInCash = useMutation(api.payouts.payMissingInCash);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const { payouts, count, total } = undecidedPayouts(overview);
  if (count === 0) return null;

  const allInCash = async () => {
    setBusy(true);
    try {
      const { changed } = await payInCash({
        eventId,
        sellerIds: payouts.map((payout) => payout.sellerId),
      });
      toast.success(t('payouts.undecided.done', { count: changed }));
    } catch (error) {
      toast.error(t('payouts.choice.failed'), { description: getUserFacingErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Notice
      variant="warning"
      title={t('payouts.undecided.title', { count, amount: formatPrice(total) })}
    >
      <p>{t('payouts.undecided.text')}</p>
      <ul className="mt-2 space-y-1">
        {(all ? payouts : payouts.slice(0, SHOWN)).map((payout) => (
          <li key={payout.sellerId} className="flex justify-between gap-3">
            <span className="min-w-0">
              <Link
                to={sellerPath(eventId, payout.sellerId, 'settlement')}
                className="font-medium underline underline-offset-2"
              >
                {payout.sellerNumber !== undefined &&
                  `${t('cash.sellerNumber', { number: payout.sellerNumber })} · `}
                {payout.name}
              </Link>
              {payout.group === 'invalid' && ` (${t('payouts.undecided.invalid')})`}
            </span>
            <span className="whitespace-nowrap tabular-nums">{formatPrice(payout.amount)} €</span>
          </li>
        ))}
      </ul>
      {count > SHOWN && !all && (
        <Button variant="link" size="sm" className="px-0 text-current" onClick={() => setAll(true)}>
          {t('payouts.undecided.more', { count: count - SHOWN })}
        </Button>
      )}
      <Button
        variant="outline"
        size="sm"
        className="mt-3 h-auto min-h-8 whitespace-normal text-foreground"
        disabled={busy}
        onClick={allInCash}
      >
        {t('payouts.undecided.allCash')}
      </Button>
    </Notice>
  );
}
