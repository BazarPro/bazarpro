import { useTranslation } from 'react-i18next';
import type { VendorWithCalculations } from '../../lib/api/types';
import { formatPrice } from '../../lib/utils';
import { InfoTip } from '../ui/info-tip';

/**
 * The seller's sales, what is taken off and what is paid out or collected. All amounts come
 * from the backend's settlement; shared by the settlement itself and the seller details, so
 * both always show the same.
 */
export function SettlementSums({
  vendor,
  soldCount,
  // The seller's fee group may have its own commission (#302); paid out: as settled
  percent = vendor.commissionPercent,
}: {
  vendor: VendorWithCalculations;
  soldCount: number;
  percent?: number;
}) {
  const { t } = useTranslation('organizer');
  const least = vendor.minCommission ? formatPrice(vendor.minCommission) : undefined;
  // With an intake fee and few sales the seller pays the bazaar instead
  const owes = vendor.payout < -0.005;
  return (
    <dl className="space-y-1 text-sm tabular-nums">
      <div className="flex justify-between gap-3">
        <dt className="text-muted-foreground">{t('settle.sold', { count: soldCount })}</dt>
        <dd className="whitespace-nowrap">{formatPrice(vendor.totalRevenue)} €</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-muted-foreground">
          {vendor.feeGroup
            ? t(least ? 'settle.commissionGroupLeast' : 'settle.commissionGroup', {
                percent,
                least,
                group: vendor.feeGroup.label,
              })
            : t(least ? 'settle.commissionLeast' : 'settle.commission', { percent, least })}{' '}
          {soldCount > 1 && vendor.commission > 0 && <InfoTip>{t('settle.rounding')}</InfoTip>}
        </dt>
        <dd className="whitespace-nowrap">
          {vendor.commission > 0 ? '−' : ''}
          {formatPrice(vendor.commission)} €
        </dd>
      </div>
      {vendor.receivedDirectly > 0.005 && (
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t('settle.receivedDirectly')}</dt>
          <dd className="whitespace-nowrap">−{formatPrice(vendor.receivedDirectly)} €</dd>
        </div>
      )}
      {vendor.intakeFee.total > 0 && (
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">
            {t('settle.intakeFee', {
              items: vendor.intakeFee.items,
              perItem: formatPrice(vendor.intakeFee.perItem),
            })}
          </dt>
          <dd className="whitespace-nowrap">−{formatPrice(vendor.intakeFee.total)} €</dd>
        </div>
      )}
      {vendor.feeCapCredit > 0 && (
        <div className="flex justify-between gap-3 text-success-soft-foreground">
          <dt>{t('settle.feeCap')}</dt>
          <dd className="whitespace-nowrap">+{formatPrice(vendor.feeCapCredit)} €</dd>
        </div>
      )}
      {!!vendor.prepaidFee && vendor.prepaidFee > 0.005 && (
        <div className="flex justify-between gap-3 text-success-soft-foreground">
          <dt>{t('settle.prepaid')}</dt>
          <dd className="whitespace-nowrap">+{formatPrice(vendor.prepaidFee)} €</dd>
        </div>
      )}
      {!!vendor.payoutRounding && Math.abs(vendor.payoutRounding) > 0.005 && (
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">
            {t('settle.payoutRounding')} <InfoTip>{t('settle.payoutRoundingInfo')}</InfoTip>
          </dt>
          <dd className="whitespace-nowrap">
            {vendor.payoutRounding > 0 ? '+' : '−'}
            {formatPrice(Math.abs(vendor.payoutRounding))} €
          </dd>
        </div>
      )}
      <div className="flex justify-between gap-3 border-t pt-2 text-base font-bold">
        <dt>
          {owes
            ? t('settle.pays', { name: vendor.name ?? t('settle.seller') })
            : t('settle.payout')}
        </dt>
        <dd className={`whitespace-nowrap ${owes ? 'text-destructive' : 'text-primary'}`}>
          {formatPrice(Math.abs(vendor.payout))} €
        </dd>
      </div>
    </dl>
  );
}
