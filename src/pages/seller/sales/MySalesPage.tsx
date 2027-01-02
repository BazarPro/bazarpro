import { formatItemPrice } from '../../../lib/productDisplay';
import { EmptyState } from '../../../components/ui/empty-state';
import { PageHeader } from '../../../components/ui/page-header';
import { useQuery } from '../../../lib/api/react';
import { CheckCircle2, Clock, Receipt } from 'lucide-react';
import { api } from '../../../lib/api/functions';
import { SellerProofButton } from '../../PurchaseProofPage';
import { Badge } from '../../../components/ui/badge';
import { ProductPlaceholder } from '../../../components/products/ProductPlaceholder';
import { StorageImage } from '../../../components/ui/StorageImage';
import { priceSourceLabel, sellerKeeps } from '../../../lib/saleBreakdown';
import { formatPrice } from '../../../lib/utils';
import { describeSellerSchedule } from '../../../lib/sellerFees';
import { isEventOver } from '../../../shared/eventPhase';
import { useMarkNoticesSeen } from '../../../hooks/useMarkNoticesSeen';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { InfoTip } from '../../../components/ui/info-tip';
import { dateLocale } from '../../../i18n/format';
import { lazyPart } from '../../../lib/lazyPage';
import { UpcomingPayout } from './UpcomingPayout';
import { ListSkeleton, Loading } from '../../../components/ui/loading';

// Only for bazaars that offer transfers
const OwnPayoutChoice = lazyPart(
  () => import('../../../components/payouts/OwnPayoutChoice'),
  'OwnPayoutChoice'
);

/** The seller's sold items per bazaar, with fee, payout and whether it was paid out. */
export function MySalesPage() {
  const { t } = useTranslation('sales');
  useMarkNoticesSeen('sales');
  const groups = useQuery(api.purchases.getMySales, {});
  // Where and when the money is: only the bazaar itself knows its pickup
  const bazaars = useQuery(api.events.getMyRegisteredEvents, { includePast: true });
  return (
    <div className="page-wide space-y-6 pb-10">
      <PageHeader title={t('mySales.title')} />

      {(bazaars ?? [])
        .filter((event) => event.startDate > Date.now())
        .sort((a, b) => a.startDate - b.startDate)
        .map((event) => (
          <UpcomingPayout key={event._id} event={event} />
        ))}

      {groups === undefined ? (
        <Loading>
          <ListSkeleton rows={4} />
        </Loading>
      ) : groups.length === 0 ? (
        <EmptyState icon={Receipt} title={t('mySales.emptyTitle')} text={t('mySales.emptyText')} />
      ) : (
        groups.map((group) => {
          // With an intake fee and few sales the seller pays the bazaar instead
          const owes = group.totals.payout < -0.005;
          const least = group.event.minCommission
            ? formatPrice(group.event.minCommission)
            : undefined;
          // Direct sales can leave nothing to hand over in either direction
          const paidText = t(group.paidByTransfer ? 'mySales.transferred' : 'mySales.paid');
          const even = Math.abs(group.totals.payout) < 0.005;
          const bazaar = bazaars?.find((event) => event._id === group.event._id);
          const over = !bazaar || isEventOver(bazaar, Date.now());
          const pickups =
            bazaar && !group.paid && !group.event.bankTransfer
              ? describeSellerSchedule(bazaar).rows.filter(
                  (row) => row.kind === 'pickup' && row.until >= Date.now()
                )
              : [];
          // Direct sales: the buyer paid the seller, who paid the commission at the desk
          const keptDirectly = group.items
            .filter((item) => item.sale.directSale)
            .reduce((sum, item) => sum + sellerKeeps(item.sale), 0);
          return (
            <section
              key={group.event._id}
              id={group.event._id}
              className="scroll-mt-24 overflow-hidden rounded-xl border bg-card shadow-xs"
            >
              <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/40 px-5 py-4">
                <div>
                  <h2 className="text-lg font-semibold">{group.event.title}</h2>
                  <p className="text-sm text-muted-foreground">
                    {new Date(group.event.startDate).toLocaleDateString(dateLocale())} ·{' '}
                    {group.sellerNumber
                      ? t('mySales.yourNumber', { number: group.sellerNumber })
                      : ''}
                    {t('mySales.soldCount', { count: group.items.length })}
                  </p>
                  {pickups.map((row) => (
                    <p key={row.value} className="mt-1 text-sm font-medium">
                      {row.label}: {row.value}
                    </p>
                  ))}
                </div>
                {even && !group.paid && !over ? null : even && !group.paid ? (
                  <Badge variant="secondary" className="gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" /> {t('mySales.even')}
                  </Badge>
                ) : group.paid ? (
                  <Badge variant="success">
                    <CheckCircle2 className="h-3.5 w-3.5" />{' '}
                    {owes ? t('mySales.paidFee') : paidText}
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="gap-1 whitespace-normal [&>svg]:shrink-0">
                    <Clock className="h-3.5 w-3.5" />{' '}
                    {t(
                      !over
                        ? 'mySales.toSettle'
                        : owes
                          ? 'mySales.payFee'
                          : group.transferPending
                            ? 'mySales.onTheWay'
                            : group.event.bankTransfer
                              ? 'mySales.notYet'
                              : 'mySales.pickUp'
                    )}
                  </Badge>
                )}
              </header>

              {group.items.length === 0 && (
                <p className="flex items-center gap-1 px-5 py-4 text-sm text-muted-foreground">
                  {t(over ? 'mySales.nothingSold' : 'mySales.nothingYet')}
                  {group.totals.intakeFee.total > 0 && (
                    <InfoTip>{t('mySales.nothingSoldInfo')}</InfoTip>
                  )}
                </p>
              )}
              <ul className="divide-y">
                {group.items.map((item) => {
                  const reduced = item.sale.totalAmount < item.sale.listPrice - 0.005;
                  return (
                    <li
                      key={item.purchaseId}
                      className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-muted">
                          {item.images[0] ? (
                            <StorageImage
                              storageId={item.images[0]}
                              sizes="48px"
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <ProductPlaceholder title={item.title} seed={item.title} size="sm" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-medium">{item.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(item.sale.soldAt).toLocaleString(dateLocale(), {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                            {reduced && (
                              <>
                                {' · '}
                                <span className="line-through">
                                  {formatItemPrice(item.sale.listPrice)}
                                </span>{' '}
                                {priceSourceLabel(item.sale)}
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4 sm:justify-end">
                        <dl className="grid grid-cols-3 gap-4 text-right text-sm tabular-nums [&_dd]:whitespace-nowrap">
                          <div>
                            <dt className="text-xs text-muted-foreground">
                              {t('mySales.soldFor')}
                            </dt>
                            <dd className="font-medium">{formatPrice(item.sale.totalAmount)} €</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-muted-foreground">{t('mySales.fee')}</dt>
                            <dd>
                              {item.sale.commission > 0 ? '−' : ''}
                              {formatPrice(item.sale.commission)} €
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-muted-foreground">
                              {item.sale.directSale
                                ? t('mySales.receivedDirectly')
                                : t('mySales.forYou')}
                            </dt>
                            <dd className="font-semibold text-primary">
                              {formatPrice(sellerKeeps(item.sale))} €
                            </dd>
                          </div>
                        </dl>
                        {item.hasProof && <SellerProofButton purchaseId={item.purchaseId} />}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {(['returned', 'donated'] as const).map((status) => {
                const items = group.unsold.filter((item) => item.status === status);
                if (items.length === 0) return null;
                return (
                  <div key={status} className="border-t px-5 py-4 text-sm">
                    <h3 className="font-medium">
                      {t(status === 'returned' ? 'mySales.backWithYou' : 'mySales.donated')}{' '}
                      <span className="font-normal text-muted-foreground">({items.length})</span>
                    </h3>
                    <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                      {items.map((item) => (
                        <li key={item.productId}>
                          <Link
                            to={`/products/view/${item.productId}`}
                            className="text-muted-foreground hover:text-foreground hover:underline"
                          >
                            {item.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}

              <footer className="border-t bg-muted/20 px-5 py-4">
                <dl className="ml-auto max-w-sm space-y-1 text-sm tabular-nums [&_dd]:whitespace-nowrap">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{t('mySales.totalSold')}</dt>
                    <dd>{formatPrice(group.totals.revenue)} €</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">
                      {group.event.feeGroup
                        ? t(least ? 'mySales.bazaarFeeGroupLeast' : 'mySales.bazaarFeeGroup', {
                            percent: group.event.commissionPercent,
                            least,
                            group: group.event.feeGroup,
                          })
                        : t(least ? 'mySales.bazaarFeeLeast' : 'mySales.bazaarFee', {
                            percent: group.event.commissionPercent,
                            least,
                          })}{' '}
                      {group.items.length > 1 && group.totals.commission > 0 && (
                        <InfoTip>{t('mySales.rounding')}</InfoTip>
                      )}
                    </dt>
                    <dd>
                      {group.totals.commission > 0 ? '−' : ''}
                      {formatPrice(group.totals.commission)} €
                    </dd>
                  </div>
                  {keptDirectly > 0.005 && (
                    <div className="flex justify-between">
                      <dt className="flex items-center gap-1 text-muted-foreground">
                        {t('mySales.keptDirectly')}
                        <InfoTip>{t('mySales.keptDirectlyInfo')}</InfoTip>
                      </dt>
                      <dd>−{formatPrice(keptDirectly)} €</dd>
                    </div>
                  )}
                  {group.totals.intakeFee.total > 0 && (
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">
                        {t('mySales.intakeFee', {
                          items: group.totals.intakeFee.items,
                          perItem: formatPrice(group.totals.intakeFee.perItem),
                        })}
                      </dt>
                      <dd>−{formatPrice(group.totals.intakeFee.total)} €</dd>
                    </div>
                  )}
                  {group.totals.feeCapCredit > 0 && (
                    <div className="flex justify-between text-success-soft-foreground">
                      <dt>{t('mySales.feeCap')}</dt>
                      <dd>+{formatPrice(group.totals.feeCapCredit)} €</dd>
                    </div>
                  )}
                  {(group.totals.prepaidFee ?? 0) > 0.005 && (
                    <div className="flex justify-between text-success-soft-foreground">
                      <dt>{t('mySales.prepaid')}</dt>
                      <dd>+{formatPrice(group.totals.prepaidFee!)} €</dd>
                    </div>
                  )}
                  {Math.abs(group.totals.payoutRounding ?? 0) > 0.005 && (
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">
                        {t('mySales.payoutRounding')}{' '}
                        <InfoTip>{t('mySales.payoutRoundingInfo')}</InfoTip>
                      </dt>
                      <dd>
                        {group.totals.payoutRounding! > 0 ? '+' : '−'}
                        {formatPrice(Math.abs(group.totals.payoutRounding!))} €
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between border-t pt-2 text-base font-bold">
                    <dt>
                      {!over && !group.paid
                        ? t(owes ? 'mySales.soFarFees' : 'mySales.soFar')
                        : even && !group.paid
                          ? t('mySales.even')
                          : owes
                            ? group.paid
                              ? t('mySales.paidFee')
                              : t('mySales.youPay')
                            : group.paid
                              ? paidText
                              : t('mySales.youGet')}
                    </dt>
                    {/* Money to pay in the colour of a due step, money to get in petrol */}
                    <dd
                      className={
                        owes && over && !group.paid
                          ? 'text-warning-soft-foreground'
                          : 'text-primary'
                      }
                    >
                      {formatPrice(Math.abs(group.totals.payout))} €
                    </dd>
                  </div>
                </dl>
              </footer>
              {group.event.bankTransfer && !group.paid && !owes && (
                <OwnPayoutChoice
                  eventId={group.event._id}
                  className="rounded-none border-0 border-t"
                />
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
