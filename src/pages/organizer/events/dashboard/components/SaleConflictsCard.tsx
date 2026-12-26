import { AlertTriangle, Check } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { InfoTip } from '../../../../../components/ui/info-tip';
import { Button } from '../../../../../components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../../components/ui/alert-dialog';
import { buttonVariants } from '../../../../../components/ui/button-variants';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../components/ui/card';
import { dateLocale } from '../../../../../i18n/format';
import { api } from '../../../../../lib/api/functions';
import { useMutation, useQuery } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import i18n from '../../../../../i18n';
import { getUserFacingErrorMessage, translateAppError } from '../../../../../lib/errors';
import { cn, formatPrice } from '../../../../../lib/utils';
import { conflictText, surplusOf, type SaleConflict } from './conflictText';
import { formatMoment } from './useProvisional';

/**
 * What the team did offline and the backend could not book afterwards: sales of items
 * sold at two desks (the buyer has paid, the money is in the till or, paid by card, on
 * the organizer's account) and refused intake
 * actions (lib/offlineActions.ts). Each one is settled by hand. Shows nothing while there
 * is none; with `history` the settled sales stay to look up (#488).
 */
export function SaleConflictsCard({
  eventId,
  canResolve,
  history = false,
  className = '',
}: {
  eventId: Id<'events'>;
  /** Money may have to go back: only who may pay out says it is done (#481) */
  canResolve: boolean;
  history?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const conflicts = useQuery(api.purchases.getSaleConflicts, { eventId });
  const failed = useQuery(api.offline.getFailedActions, { eventId });
  const resolveSale = useMutation(api.purchases.resolveSaleConflict);
  const resolveAction = useMutation(api.offline.resolveFailedAction);
  const [resolving, setResolving] = useState<string | null>(null);
  /** The sale to settle: first the question whether the money went back */
  const [asked, setAsked] = useState<SaleConflict | null>(null);
  const [asking, setAsking] = useState(false);

  const settled = history ? (conflicts ?? []).filter((c) => c.resolvedAt !== undefined) : [];
  const rows: Row[] = [
    ...(conflicts ?? [])
      .filter((conflict) => conflict.resolvedAt === undefined)
      .map((conflict) => {
        const { surplus, giveBack, why } = conflictText(t, conflict);
        return {
          id: conflict._id,
          title: conflict.title,
          detail: (
            <>
              <span className="block font-medium">
                {surplus} {giveBack}
              </span>
              <span className="block text-muted-foreground">{why}</span>
            </>
          ),
          at: conflict.soldAt,
          amount: surplusOf(conflict),
          sale: conflict,
        };
      }),
    ...(failed ?? [])
      .filter((action) => action.resolvedAt === undefined)
      .map((action) => ({
        id: action._id,
        title: action.label || t('conflicts.action'),
        detail: t('conflicts.actionRefused', { reason: refusalText(action) }),
        at: action.doneAt,
        who: action.userName,
      })),
  ];
  if (rows.length === 0 && settled.length === 0) return null;

  const settle = async (id: string, save: () => Promise<unknown>) => {
    setResolving(id);
    try {
      await save();
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setResolving(null);
    }
  };

  const answer = (refunded: boolean) =>
    asked && void settle(asked._id, () => resolveSale({ conflictId: asked._id, refunded }));

  const past = settled.length > 0 && (
    <details className="rounded-xl border bg-card text-card-foreground">
      <summary className="cursor-pointer rounded-xl px-4 py-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {t('conflicts.done.title', { count: settled.length })}
      </summary>
      <ul className="divide-y border-t">
        {settled.map((conflict) => (
          <Settled key={conflict._id} conflict={conflict} />
        ))}
      </ul>
    </details>
  );
  if (rows.length === 0) return <div className={className}>{past}</div>;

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
              <div className="col-span-2 text-sm [overflow-wrap:anywhere] sm:col-span-1 sm:col-start-1 sm:row-start-2">
                {row.detail}
              </div>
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
                  onClick={() => {
                    const { id, sale } = row;
                    if (!sale) return void settle(id, () => resolveAction({ actionId: id }));
                    setAsked(sale);
                    setAsking(true);
                  }}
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
        {past && <div className="mt-3">{past}</div>}
      </CardContent>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('conflicts.refund.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {asked && `${asked.title}: ${conflictText(t, asked).question}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('actions.cancel', { ns: 'common' })}</AlertDialogCancel>
            <AlertDialogAction
              className={cn(buttonVariants({ variant: 'outline' }), 'shadow-none')}
              onClick={() => answer(false)}
            >
              {t('conflicts.refund.no')}
            </AlertDialogAction>
            <AlertDialogAction onClick={() => answer(true)}>
              {t('conflicts.refund.yes')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

/** A sale the team has settled: what was wrong, whether the money went back, by whom. */
function Settled({ conflict }: { conflict: SaleConflict }) {
  const { t } = useTranslation('organizer');
  const { surplus, why, kept } = conflictText(t, conflict);
  const time = formatMoment(conflict.resolvedAt!);
  return (
    <li className="space-y-0.5 px-4 py-3 text-sm [overflow-wrap:anywhere]">
      <p className="font-medium">{conflict.title}</p>
      <p className="text-muted-foreground">
        {surplus} {why}
      </p>
      {conflict.refunded !== undefined && (
        <p>{conflict.refunded ? t('conflicts.done.refunded') : kept}</p>
      )}
      <p className="text-xs text-muted-foreground">
        {conflict.resolvedBy
          ? t('conflicts.done.by', { time, name: conflict.resolvedBy })
          : t('conflicts.done.at', { time })}
      </p>
    </li>
  );
}

/** One thing to settle: a sale that could not be booked or a refused offline action. */
type Row = {
  id: string;
  title: string;
  detail: ReactNode;
  at: number;
  who?: string;
  /** Money taken for a sale */
  amount?: number;
  /** The sale it is about; without one a refused action */
  sale?: SaleConflict;
};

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
