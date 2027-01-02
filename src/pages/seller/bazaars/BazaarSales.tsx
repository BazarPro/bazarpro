import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Progress } from '../../../components/ui/progress';
import type { SoldSoFar } from '../../../lib/soldSoFar';
import { formatPrice } from '../../../lib/utils';

/** How much one has sold at a bazaar so far; leads to the single sales. */
export function BazaarSales({
  eventId,
  soFar: { sold, payout, paid },
  itemCount = 0,
}: {
  eventId: string;
  soFar: SoldSoFar;
  itemCount?: number;
}) {
  const { t } = useTranslation('sales');
  // An item deleted after its sale is still sold, but no longer counted
  const known = itemCount >= sold && itemCount > 0;
  return (
    <Link
      to={`/my-sales#${eventId}`}
      className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-xs outline-none hover:border-primary/50 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="min-w-0 flex-1 space-y-2">
        <span className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span className="text-sm font-medium">
            {sold === 0
              ? t('soFar.nothingYet')
              : known
                ? t('soFar.soldOf', { sold, total: itemCount })
                : t('soFar.sold', { count: sold })}
          </span>
          {sold > 0 && (
            <span className="text-sm text-muted-foreground">
              {t(
                payout < -0.005
                  ? paid
                    ? 'soFar.feePaid'
                    : 'soFar.pay'
                  : paid
                    ? 'soFar.got'
                    : 'soFar.get'
              )}{' '}
              <span className="text-lg font-semibold tabular-nums whitespace-nowrap text-foreground">
                {formatPrice(Math.abs(payout))} €
              </span>
            </span>
          )}
        </span>
        {known && <Progress aria-hidden value={(sold / itemCount) * 100} className="h-2" />}
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
