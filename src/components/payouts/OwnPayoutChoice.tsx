import { useState } from 'react';
import { Banknote, Landmark } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation, useOptionalQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { formatIban } from '../../shared/iban';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { InfoTip } from '../ui/info-tip';
import { PayoutChoiceForm, type PayoutChoice } from './PayoutChoiceForm';

/**
 * The seller chooses how to get the money of a bazaar (#421), with the own IBAN in full.
 * Renders nothing where the bazaar pays in cash only, and once the money is paid. Fixed with
 * the first item handed in; whoever has not chosen by then still can, once.
 */
export function OwnPayoutChoice({
  eventId,
  className,
}: {
  eventId: Id<'events'>;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const mine = useOptionalQuery(api.payouts.getMine, { eventId });
  const save = useMutation(api.payouts.setMine);
  const [editing, setEditing] = useState(false);
  if (!mine || mine.locked === 'paid' || mine.locked === 'closed') return null;

  const { method, account, locked } = mine;
  const chosen = method === 'cash' || !!account;
  const Icon = method === 'cash' ? Banknote : Landmark;

  const onSave = async (choice: PayoutChoice) => {
    try {
      await save({ eventId, ...choice });
      toast.success(t('payoutChoice.saved'));
      setEditing(false);
    } catch (error) {
      toast.error(t('payoutChoice.failed'), { description: getUserFacingErrorMessage(error) });
    }
  };

  return (
    <section
      className={cn('rounded-xl border bg-card p-5 sm:p-6', className)}
      aria-labelledby={`payout-choice-${eventId}`}
      data-testid="own-payout-choice"
    >
      <h2
        id={`payout-choice-${eventId}`}
        className="mb-3 flex items-center gap-1 text-lg font-semibold"
      >
        {t('payoutChoice.title')}
        <InfoTip>{t('payoutChoice.privacy')}</InfoTip>
      </h2>
      {locked || (chosen && !editing) ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3 text-sm">
            <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="font-medium">{t(`payoutChoice.${method ?? 'transfer'}`)}</p>
              {account ? (
                <p className="text-muted-foreground tabular-nums">
                  {account.holder}
                  <br />
                  {formatIban(account.iban)}
                </p>
              ) : (
                <p className="text-muted-foreground">
                  {t(method === 'cash' ? 'payoutChoice.cashText' : 'payoutChoice.unreadable')}
                </p>
              )}
              {locked && (
                <p className="mt-1 text-muted-foreground">
                  {t(
                    locked === 'cash'
                      ? 'payoutChoice.lockedCash'
                      : locked === 'exported'
                        ? 'payoutChoice.lockedExported'
                        : 'payoutChoice.lockedHandedIn'
                  )}
                </p>
              )}
            </div>
          </div>
          {!locked && (
            <Button
              variant="outline"
              className="shrink-0 self-start"
              onClick={() => setEditing(true)}
            >
              {t('payoutChoice.change')}
            </Button>
          )}
        </div>
      ) : (
        <PayoutChoiceForm
          // Someone who chose a transfer whose details are gone types them again
          method={method}
          account={{
            holder: account?.holder ?? mine.name,
            iban: account ? formatIban(account.iban) : '',
          }}
          onSave={onSave}
          onCancel={editing ? () => setEditing(false) : undefined}
        />
      )}
    </section>
  );
}
