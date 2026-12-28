import type { ReactNode } from 'react';
import { Notice } from '../../../../components/ui/notice';
import { PageHeader } from '../../../../components/ui/page-header';
import { useApiClient, useOptionalQuery, useQuery } from '../../../../lib/api/react';
import { openTransfers } from '../../../../lib/payouts';
import { sellerPath } from '../../../../lib/sellerPath';
import { pendingChangesPath, usePendingChanges } from '../../../../lib/pendingChanges';
import { useDisconnected } from '../../../../lib/offlineMode';
import { dateLocale } from '../../../../i18n/format';
import { Link, useParams } from 'react-router-dom';
import { Button } from '../../../../components/ui/button';
import { api } from '../../../../lib/api/functions';
import type { Id } from '../../../../lib/api/types';
import {
  ArrowRight,
  Banknote,
  ChartColumn,
  CloudUpload,
  CreditCard,
  Receipt,
  Users,
} from 'lucide-react';
import { formatPrice } from '../../../../lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../components/ui/card';
import { Progress } from '../../../../components/ui/progress';
import { useTranslation } from 'react-i18next';
import { CashiersCard } from './components/CashiersCard';
import { ComparisonCard } from './components/ComparisonCard';
import { ProofOfOffersCard } from './components/ProofOfOffersCard';
import { SettlementExportCard } from './components/SettlementExportCard';
import { PayoutsCard } from '../../../../components/payouts/PayoutsCard';
import { SaleConflictsCard } from './components/SaleConflictsCard';
import { PageSkeleton } from '../../../../components/ui/loading';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { RegistersSection } from '../../../../components/registers/RegistersSection';
import { InfoTip } from '../../../../components/ui/info-tip';

function ToSeller({
  eventId,
  sellerId,
  children,
}: {
  eventId: string;
  sellerId?: string;
  children: ReactNode;
}) {
  if (!sellerId) return <span className="min-w-0 truncate">{children}</span>;
  return (
    <Link
      to={sellerPath(eventId, sellerId, 'settlement')}
      className="min-w-0 truncate font-medium underline underline-offset-2"
    >
      {children}
    </Link>
  );
}

/**
 * What should be in the cash box right now, and whose money it is:
 * cash = sales − card payments − payouts so far + item fees paid in
 *      = payouts still due − item fees still to collect + commission + item fees
 *        − card payments − what payouts were rounded up − item fees paid to the account.
 * Card payments are on the organizer's account, while payouts are made in cash.
 */
export function CashReconciliationPage() {
  const { t } = useTranslation('organizer');
  const { eventId } = useParams<{ eventId: string }>();
  const { isLoading, can } = useEventAccess(eventId as Id<'events'>);
  const summary = useQuery(
    api.events.getEventFinancialSummary,
    can('cashSummary') ? { eventId: eventId as Id<'events'> } : 'skip'
  );
  const event = useQuery(api.events.getEvent, { id: eventId as Id<'events'> });
  const payouts = useOptionalQuery(
    api.payouts.getOverview,
    can('payout') ? { eventId: eventId as Id<'events'> } : 'skip'
  );
  const registers = useOptionalQuery(
    api.cashRegisters.getSummary,
    can('cashSummary') ? { eventId: eventId as Id<'events'> } : 'skip'
  );
  // Sold on this device and not booked yet: in the box, but not in the backend's sum
  const { sales: waiting, takings } = usePendingChanges(eventId);
  const disconnected = useDisconnected();
  const client = useApiClient();
  const asOf = disconnected
    ? client.answeredAt(api.events.getEventFinancialSummary, {
        eventId: eventId as Id<'events'>,
      })
    : undefined;

  if (isLoading) return <PageSkeleton className="pb-10" />;
  const receipts = (can('sale') || can('cashSummary')) && (
    <div className="flex flex-wrap gap-2">
      {can('cashSummary') && (
        <Button asChild variant="outline">
          <Link to={`/events/view/${eventId}/live`}>
            <ChartColumn /> {t('live.title')}
          </Link>
        </Button>
      )}
      <Button asChild variant="outline">
        <Link to={`/events/view/${eventId}/receipts`}>
          <Receipt className="h-4 w-4" />
          {t('receipts.title')}
        </Link>
      </Button>
    </div>
  );
  // Helpers without the cash summary still see the offline sales the desk could not book
  if (!can('cashSummary')) {
    return (
      <div className="page-wide space-y-6 pb-10">
        <PageHeader title={t('cash.title')} actions={receipts} />
        {(can('sale') || can('payout')) && (
          <SaleConflictsCard eventId={eventId as Id<'events'>} canResolve={can('payout')} history />
        )}
        {can('payout') && (
          <PayoutsCard eventId={eventId as Id<'events'>} incomplete={waiting.length > 0} />
        )}
        <p className="p-8 text-center text-muted-foreground">
          {t('helper.cashSummary', { ns: 'errors' })}
        </p>
      </div>
    );
  }
  if (!summary) {
    return <PageSkeleton className="pb-10" />;
  }

  const allPaid =
    summary.vendorsTotalCount > 0 && summary.vendorsPaidCount === summary.vendorsTotalCount;
  const collecting = summary.totalFeesToCollect > 0.005;
  // Older backends do not send it
  const capCredits = summary.totalFeeCapCredits ?? 0;
  const cardRevenue = summary.totalCardRevenue ?? 0;
  const byCard = cardRevenue > 0.005;
  // Paid from the account, so the box still holds it
  const transferred = summary.totalTransferred ?? 0;
  // What was in the registers before the first sale
  const float = registers?.totalFloat ?? 0;
  const inTheBox = Math.round((summary.cashInHandSoll + float) * 100) / 100;
  // Card payments are on the account, payouts are in cash: the box may run short
  const cashShort = inTheBox < -0.005;
  // Direct sale: the sellers have their money, so there may be nobody to settle
  const nothingToSettle = summary.vendorsTotalCount === 0 && summary.totalDirectSales > 0.005;
  const openCount = summary.vendorsTotalCount - summary.vendorsPaidCount;
  // Whose money goes to the account is not served at the table
  const byTransfer = payouts ? openTransfers(payouts, true).count : 0;
  const atTheTable = Math.max(0, openCount - byTransfer);
  const rounding = summary.totalPayoutRounding ?? 0;
  const prepaidToAccount = (summary.totalPrepaidFees ?? 0) - (summary.totalPrepaidCash ?? 0);
  const payoutProgress =
    summary.vendorsTotalCount > 0
      ? (summary.vendorsPaidCount / summary.vendorsTotalCount) * 100
      : 0;

  const progress = nothingToSettle ? (
    <Notice variant="success">{t('cash.directNoPayout')}</Notice>
  ) : summary.vendorsTotalCount === 0 ? (
    <p className="text-sm text-muted-foreground">{t('cash.noneToSettle')}</p>
  ) : (
    <div className="space-y-2">
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm tabular-nums">
        <span className="font-medium">
          {t('cash.progress', {
            paid: summary.vendorsPaidCount,
            total: summary.vendorsTotalCount,
          })}
        </span>
        <span className="text-muted-foreground">
          {t('cash.paid')} {formatPrice(summary.totalPaidOut)} € · {t('cash.open')}{' '}
          {formatPrice(summary.totalPendingPayout)} €
        </span>
      </div>
      <Progress value={payoutProgress} className="h-2" />
    </div>
  );
  const openEnds = (collecting || allPaid) && (
    <>
      {collecting && (
        <Notice
          variant="warning"
          title={
            <span className="flex items-center gap-1">
              {t('cash.sellersToCollect')}
              <InfoTip>{t('cash.sellersToCollectInfo')}</InfoTip>
            </span>
          }
        >
          <ul className="grid grid-cols-1 gap-x-8 gap-y-1 tabular-nums sm:grid-cols-2">
            {summary.sellersToCollect.map((seller, index) => (
              <li key={index} className="flex justify-between gap-3">
                <ToSeller eventId={eventId!} sellerId={seller.sellerId}>
                  {seller.sellerNumber
                    ? `${t('cash.sellerNumber', { number: seller.sellerNumber })} · `
                    : ''}
                  {seller.name}
                </ToSeller>
                <span className="whitespace-nowrap font-medium">
                  {formatPrice(seller.amount)} €
                </span>
              </li>
            ))}
          </ul>
        </Notice>
      )}
      {allPaid && (
        <Notice variant="success">
          {t(
            transferred > 0.005
              ? 'cash.allPaidTransferred'
              : summary.totalIntakeFees > 0
                ? 'cash.allPaidWithFees'
                : 'cash.allPaid'
          )}
        </Notice>
      )}
    </>
  );
  const toSettlePath =
    atTheTable > 0 ? `/events/view/${eventId}/settle` : `/events/view/${eventId}/transfers`;

  return (
    <div className="page-wide space-y-6 pb-10">
      <PageHeader title={t('cash.title')} actions={receipts} />

      {(can('sale') || can('payout')) && (
        <SaleConflictsCard eventId={eventId as Id<'events'>} canResolve={can('payout')} history />
      )}

      {/* The one figure that matters, how it splits up, and the one thing to do */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-6 pt-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:items-start">
          <div className="min-w-0 space-y-5">
            {/* A container, so the big figure fits its width: five digits with large text */}
            <div className="@container">
              <p className="flex items-center gap-1 text-sm font-medium text-muted-foreground">
                <span>
                  {t('cash.shouldBe')}{' '}
                  {asOf !== undefined && (
                    <span className="font-normal">
                      ·{' '}
                      {t('checkout.offline.text', {
                        time: new Date(asOf).toLocaleTimeString(dateLocale(), {
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                      })}
                    </span>
                  )}
                </span>
                <InfoTip label={t('cash.howTitle')}>
                  <span className="block font-semibold">{t('cash.howTitle')}</span>
                  <span className="mt-1 block tabular-nums">
                    {t('cash.income', { count: summary.salesCount })}:{' '}
                    {formatPrice(summary.totalNetRevenue)} €
                    {summary.totalDirectSales > 0.005 &&
                      ` · ${t('cash.directSales')}: −${formatPrice(summary.totalDirectSales - summary.totalDirectCommission)} €`}
                    {byCard &&
                      ` · ${t('cash.card', { count: summary.cardSalesCount })}: −${formatPrice(cardRevenue)} €`}
                    {' · '}
                    {t('cash.paidOut')}: −{formatPrice(summary.totalPaidOut)} €
                    {transferred > 0.005 &&
                      ` (${t('cash.transferredInfo', { amount: formatPrice(transferred) })})`}
                    {summary.totalFeesCollected > 0.005 &&
                      ` · ${t('cash.feesCollectedIncome')}: +${formatPrice(summary.totalFeesCollected)} €`}
                    {(summary.totalPrepaidCash ?? 0) > 0.005 &&
                      ` · ${t('cash.prepaidCash')}: +${formatPrice(summary.totalPrepaidCash!)} €`}
                  </span>
                  {summary.totalDiscounts > 0.005 && (
                    <span className="mt-1 block">
                      {t('cash.discounts', {
                        gross: formatPrice(summary.totalGrossRevenue),
                        discounts: formatPrice(summary.totalDiscounts),
                      })}
                    </span>
                  )}
                  <span className="mt-1 block">{t('cash.allDesksOnline')}</span>
                </InfoTip>
              </p>
              <p className="mt-1 flex items-center gap-3 whitespace-nowrap text-[min(2.25rem,11cqw)] font-extrabold tabular-nums sm:text-5xl">
                <Banknote className="h-8 w-8 shrink-0 text-primary sm:h-10 sm:w-10" />
                {formatPrice(inTheBox)} €
              </p>
              {waiting.length > 0 && (
                <div className="mt-2 space-y-1 text-sm font-medium text-warning-soft-foreground">
                  <p className="flex items-start gap-2">
                    <CloudUpload className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      {t('cash.waiting', {
                        count: waiting.length,
                        amount: formatPrice(takings.cash),
                      })}
                      {takings.card > 0.005 &&
                        ` ${t('cash.waitingCard', { amount: formatPrice(takings.card) })}`}
                    </span>
                  </p>
                  <p className="pl-6">
                    {t('cash.withWaiting', {
                      amount: formatPrice(Math.round((inTheBox + takings.cash) * 100) / 100),
                    })}
                  </p>
                </div>
              )}
              {byCard && (
                <p className="mt-2 flex items-start gap-2 text-sm text-muted-foreground">
                  <CreditCard className="mt-0.5 h-4 w-4 shrink-0" />
                  {t('cash.cardNote', { amount: formatPrice(cardRevenue) })}
                </p>
              )}
            </div>
            {cashShort && (
              <Notice variant="warning">
                {t('cash.cashShort', { amount: formatPrice(-inTheBox) })}
              </Notice>
            )}
            {waiting.length > 0 && (
              <Notice
                variant="warning"
                action={
                  <Button asChild size="sm" variant="outline">
                    <Link to={pendingChangesPath(eventId!)}>{t('cash.showWaiting')}</Link>
                  </Button>
                }
              >
                {t('cash.waitingFirst')}
              </Notice>
            )}
            {/* The one thing to do here: pay the sellers still waiting */}
            {can('payout') &&
              !allPaid &&
              !nothingToSettle &&
              !waiting.length &&
              summary.vendorsTotalCount > 0 && (
                // How many are open as a small badge, so the words stay on one line on
                // phones; with large text it wraps, rounded less so two lines do not look squeezed
                <Button
                  asChild
                  size="lg"
                  className="h-auto min-h-11 whitespace-normal max-sm:w-full max-sm:rounded-2xl"
                >
                  <Link to={toSettlePath}>
                    {/* Phones: room for the words and the count on one line */}
                    <Users className="h-5 w-5 max-sm:hidden" />
                    {t(atTheTable > 0 ? 'cash.settleNow' : 'transfers.title')}
                    <span
                      className="min-w-6 shrink-0 rounded-full bg-tag-foreground/15 px-1.5 py-0.5 text-center text-sm font-semibold tabular-nums"
                      title={t('cash.openCount', { count: atTheTable || byTransfer })}
                    >
                      <span aria-hidden="true">{atTheTable || byTransfer}</span>
                      <span className="sr-only">
                        {t('cash.openCount', { count: atTheTable || byTransfer })}
                      </span>
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              )}
          </div>

          {/* What the sum is made of, read like a receipt */}
          {/* Label and amount side by side; the amount moves below where words would break */}
          <dl className="divide-y rounded-xl border bg-muted/40 text-sm tabular-nums">
            <div className="px-4 py-2 text-xs font-semibold text-muted-foreground">
              {t('cash.breakdown')}
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-3">
              <dt>
                {t('cash.pending')}
                {(summary.totalPendingTransfer ?? 0) > 0.005 && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {t('cash.pendingTransfer', {
                      amount: formatPrice(summary.totalPendingTransfer!),
                    })}
                  </span>
                )}
              </dt>
              <dd className="ml-auto whitespace-nowrap text-base font-semibold">
                {formatPrice(summary.totalPendingPayout)} €
              </dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-3">
              <dt>
                <span className="inline-flex items-center gap-1">
                  <span aria-hidden="true" className="text-muted-foreground">
                    +
                  </span>
                  {summary.totalIntakeFees > 0 ? t('cash.commissionAndFees') : t('cash.commission')}
                  <InfoTip>
                    {t('cash.keepsInfo')}
                    {summary.totalIntakeFees > 0 &&
                      ' ' +
                        t('cash.split', {
                          commission: formatPrice(summary.totalCommission),
                          fees: formatPrice(summary.totalIntakeFees),
                        })}
                  </InfoTip>
                </span>
                {capCredits > 0 && (
                  <span className="mt-0.5 block text-xs text-success-soft-foreground">
                    {t('cash.capSplit', { amount: formatPrice(capCredits) })}
                  </span>
                )}
              </dt>
              <dd className="ml-auto whitespace-nowrap text-base font-semibold">
                {formatPrice(summary.totalCommission + summary.totalIntakeFees - capCredits)} €
              </dd>
            </div>
            {collecting && (
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-3 text-warning-soft-foreground">
                <dt>
                  <span aria-hidden="true" className="mr-1">
                    −
                  </span>
                  {t('cash.feesToCollect')}
                </dt>
                <dd className="ml-auto whitespace-nowrap text-base font-semibold">
                  {formatPrice(summary.totalFeesToCollect)} €
                </dd>
              </div>
            )}
            {byCard && (
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-3">
                <dt>
                  <span aria-hidden="true" className="mr-1 text-muted-foreground">
                    −
                  </span>
                  {t('cash.cardTile')}
                </dt>
                <dd className="whitespace-nowrap text-base font-semibold">
                  {formatPrice(cardRevenue)} €
                </dd>
              </div>
            )}
            {transferred > 0.005 && (
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-3">
                <dt>
                  <span aria-hidden="true" className="mr-1 text-muted-foreground">
                    +
                  </span>
                  {t('cash.transferred')}
                </dt>
                <dd className="ml-auto whitespace-nowrap text-base font-semibold">
                  {formatPrice(transferred)} €
                </dd>
              </div>
            )}
            {Math.abs(rounding) > 0.005 && (
              <Line sign={rounding > 0 ? '−' : '+'} label={t('cash.rounding')} amount={rounding} />
            )}
            {prepaidToAccount > 0.005 && (
              <Line sign="−" label={t('cash.prepaidToAccount')} amount={prepaidToAccount} />
            )}
            {float > 0.005 && <Line sign="+" label={t('registers.float')} amount={float} />}
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-3 font-semibold">
              <dt>
                <span aria-hidden="true" className="mr-1 text-muted-foreground">
                  =
                </span>
                {t('cash.shouldBe')}
              </dt>
              <dd className="ml-auto whitespace-nowrap text-base">{formatPrice(inTheBox)} €</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      {can('payout') ? (
        <PayoutsCard
          eventId={eventId as Id<'events'>}
          incomplete={waiting.length > 0}
          footer={openEnds}
        >
          {progress}
        </PayoutsCard>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Users className="h-5 w-5 text-muted-foreground" />
              {t('payouts.title')}
              <InfoTip>{t('cash.settlementsInfo')}</InfoTip>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {progress}
            {openEnds}
          </CardContent>
        </Card>
      )}
      <RegistersSection eventId={eventId as Id<'events'>} />
      <CashiersCard eventId={eventId as Id<'events'>} />
      {event && <ComparisonCard eventId={event._id} startDate={event.startDate} />}

      {/* Both list the sellers with name, address and revenue */}
      {can('sellerData') && (
        <div className="grid gap-6 md:grid-cols-2">
          <SettlementExportCard eventId={eventId as Id<'events'>} incomplete={waiting.length > 0} />
          <ProofOfOffersCard eventId={eventId as Id<'events'>} />
        </div>
      )}
    </div>
  );
}

/** One more line of what the sum is made of */
function Line({ sign, label, amount }: { sign: '+' | '−'; label: string; amount: number }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-3">
      <dt>
        <span aria-hidden="true" className="mr-1 text-muted-foreground">
          {sign}
        </span>
        {label}
      </dt>
      <dd className="ml-auto whitespace-nowrap text-base font-semibold">
        {formatPrice(Math.abs(amount))} €
      </dd>
    </div>
  );
}
