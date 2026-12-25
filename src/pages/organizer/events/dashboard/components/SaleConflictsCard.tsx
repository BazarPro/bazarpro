import { AlertTriangle, Check } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { InfoTip } from '../../../../../components/ui/info-tip';
import { Button } from '../../../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../components/ui/card';
import { dateLocale } from '../../../../../i18n/format';
import { api } from '../../../../../lib/api/functions';
import { useMutation, useQuery } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import i18n from '../../../../../i18n';
import { getUserFacingErrorMessage, translateAppError } from '../../../../../lib/errors';
import { formatPrice } from '../../../../../lib/utils';

/**
 * What the team did offline and the backend could not book afterwards: sales of items
 * sold at two desks (the buyer has paid, the money is in the till or, paid by card, on
 * the organizer's account) and refused intake
 * actions (lib/offlineActions.ts). Each one is settled by hand. Shows nothing while
 * there is none.
 */
export function SaleConflictsCard({
  eventId,
  canResolve,
  className = '',
}: {
  eventId: Id<'events'>;
  /** Money may have to go back: only who may pay out says it is done (#481) */
  canResolve: boolean;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const conflicts = useQuery(api.purchases.getSaleConflicts, { eventId });
  const failed = useQuery(api.offline.getFailedActions, { eventId });
  const resolveSale = useMutation(api.purchases.resolveSaleConflict);
  const resolveAction = useMutation(api.offline.resolveFailedAction);
  const [resolving, setResolving] = useState<string | null>(null);

  const rows: Row[] = [
    ...(conflicts ?? [])
      .filter((conflict) => conflict.resolvedAt === undefined)
      .map((conflict) => ({
        id: conflict._id,
        title: conflict.title,
        detail: [
          t(`conflicts.reason.${reasonKey(conflict.reason)}`),
          // Paid by card: the refund goes back over SumUp, not from the till
          conflict.paymentMethod === 'card' &&
            (conflict.cardTransactionCode
              ? t('conflicts.cardCode', { code: conflict.cardTransactionCode })
              : t('conflicts.card')),
        ]
          .filter(Boolean)
          .join(' · '),
        at: conflict.soldAt,
        who: conflict.cashier,
        amount: conflict.amount,
        resolve: () => resolveSale({ conflictId: conflict._id }),
      })),
    ...(failed ?? [])
      .filter((action) => action.resolvedAt === undefined)
      .map((action) => ({
        id: action._id,
        title: action.label || t('conflicts.action'),
        detail: t('conflicts.actionRefused', { reason: refusalText(action) }),
        at: action.doneAt,
        who: action.userName,
        resolve: () => resolveAction({ actionId: action._id }),
      })),
  ];
  if (rows.length === 0) return null;

  const onResolve = async (row: Row) => {
    setResolving(row.id);
    try {
      await row.resolve();
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setResolving(null);
    }
  };

  return (
    <Card className={`border-warning-soft-foreground/30 bg-warning-soft ${className}`}>
      <CardHeader className="p-3 sm:p-4">
        <div className="flex items-center gap-2 text-warning-soft-foreground">
          <AlertTriangle className="size-5 shrink-0" />
          <CardTitle className="text-base">
            {t('conflicts.title', { count: rows.length })}
          </CardTitle>
          <InfoTip label={t('conflicts.help')} className="size-7 text-current">
            {t('conflicts.text')}
          </InfoTip>
        </div>
      </CardHeader>
      <CardContent className="px-3 pb-3 sm:px-4 sm:pb-4">
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map((row) => (
            <li
              key={row.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
            >
              <p className="font-semibold [overflow-wrap:anywhere]">{row.title}</p>
              {row.amount !== undefined && (
                <span className="col-start-2 row-start-1 whitespace-nowrap font-semibold tabular-nums">
                  {formatPrice(row.amount)} €
                </span>
              )}
              <p className="col-span-2 text-sm [overflow-wrap:anywhere] sm:col-span-1 sm:col-start-1 sm:row-start-2">
                {row.detail}
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere] sm:col-start-1 sm:row-start-3">
                {new Date(row.at).toLocaleString(dateLocale(), {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
                {row.who && (
                  <span className="block sm:inline">
                    {' '}
                    <span className="max-sm:hidden">· </span>
                    {row.who}
                  </span>
                )}
              </p>
              {canResolve && (
                <Button
                  size="sm"
                  variant="outline"
                  className="col-start-2 row-start-3 mt-1 justify-self-end gap-1.5 sm:col-start-3 sm:row-span-3 sm:row-start-1 sm:mt-0"
                  loading={resolving === row.id}
                  disabled={resolving !== null}
                  onClick={() => void onResolve(row)}
                >
                  <Check className="h-4 w-4" />
                  {t('conflicts.resolve')}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {!canResolve && (
          <p className="mt-2 text-sm text-warning-soft-foreground">{t('team.conflictsReadOnly')}</p>
        )}
      </CardContent>
    </Card>
  );
}

/** One thing to settle: a sale that could not be booked or a refused offline action. */
type Row = {
  id: string;
  title: string;
  detail: string;
  at: number;
  who?: string;
  /** Money taken for a sale */
  amount?: number;
  resolve: () => Promise<unknown>;
};

/** The error code of the backend (purchases.rs) as a text key. */
function reasonKey(reason: string): 'sold' | 'sellerPaid' | 'gone' | 'directSale' | 'other' {
  switch (reason) {
    case 'product.notForSale':
      return 'sold';
    case 'seller.paidOutNoSales':
      return 'sellerPaid';
    case 'notFound.product':
      return 'gone';
    case 'checkout.directSaleMismatch':
      return 'directSale';
    default:
      return 'other';
  }
}

/**
 * Why the backend refused an offline action, in the app's language. Rows from before the
 * backend kept the parameters, and codes the app has no text for, show the stored text.
 */
function refusalText(action: {
  error: string;
  errorMessage: string;
  errorParams?: Record<string, string | number>;
  errorCause?: { code: string; params?: Record<string, string | number> };
}): string {
  if (!action.errorParams || !i18n.exists(action.error, { ns: 'errors' })) {
    return action.errorMessage;
  }
  return translateAppError({
    code: action.error,
    params: action.errorParams,
    cause: action.errorCause,
  });
}
