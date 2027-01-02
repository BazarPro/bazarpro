import { useTranslation } from 'react-i18next';
import { InfoTip } from '../../../../../components/ui/info-tip';
import type { Api, FunctionReturnType } from '../../../../../lib/api/types';
import { cn, formatPrice } from '../../../../../lib/utils';

export type FinancialSummary = FunctionReturnType<Api['events']['getEventFinancialSummary']>;

/** How the money of the whole bazaar splits up: what came in, what goes to the sellers, what stays */
function resultOf(summary: FinancialSummary) {
  const taken = summary.totalNetRevenue - summary.totalDirectSales + summary.totalDirectCommission;
  const card = summary.totalCardRevenue ?? 0;
  const stays =
    summary.totalCommission +
    summary.totalIntakeFees -
    (summary.totalFeeCapCredits ?? 0) -
    (summary.totalPayoutRounding ?? 0);
  return { cash: taken - card, card, sellers: taken - stays, stays };
}

export function ResultTable({
  summary,
  title,
  className,
}: {
  summary: FinancialSummary;
  title: string;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const { cash, card, sellers, stays } = resultOf(summary);
  const open = summary.vendorsPaidCount < summary.vendorsTotalCount;
  const line = 'flex flex-wrap items-baseline justify-between gap-x-3 py-3';
  return (
    <section className={className} data-testid="result">
      <h2 className="mb-1 text-xl font-extrabold">
        {title}
        {open && (
          <span className="ml-2 font-sans text-base font-normal text-muted-foreground">
            {t('result.provisional')}
          </span>
        )}
      </h2>
      <dl className="divide-y tabular-nums">
        <div className={line}>
          <dt>{t('result.cash')}</dt>
          <dd className="font-semibold">{formatPrice(cash)} €</dd>
        </div>
        {card > 0.005 && (
          <div className={line}>
            <dt>{t('result.card')}</dt>
            <dd className="font-semibold">{formatPrice(card)} €</dd>
          </div>
        )}
        <div className={line}>
          <dt>{t('result.sellers')}</dt>
          <dd className="font-semibold">
            {sellers > 0.005 && '−'}
            {formatPrice(Math.abs(sellers))} €
          </dd>
        </div>
        <div className={cn(line, 'border-t-2 border-foreground text-xl font-extrabold')}>
          <dt className="flex items-center gap-1">
            {t('result.stays')}
            <InfoTip>
              {t('cash.split', {
                commission: formatPrice(summary.totalCommission),
                fees: formatPrice(summary.totalIntakeFees),
              })}
            </InfoTip>
          </dt>
          <dd>{formatPrice(stays)} €</dd>
        </div>
      </dl>
    </section>
  );
}
