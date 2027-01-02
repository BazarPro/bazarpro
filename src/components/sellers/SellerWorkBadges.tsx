import { Banknote, CheckCircle2, Coins, HandHelping, Landmark, PackageCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { VendorWithCalculations } from '../../lib/api/types';
import type { SellerWork } from '../../lib/sellerWork';
import { cn, formatPrice } from '../../lib/utils';
import { Badge } from '../ui/badge';

const MONEY_ICONS = {
  payOut: Banknote,
  collect: Coins,
  settle: Banknote,
  transfer: Landmark,
  onTheWay: Landmark,
};

/**
 * What is still open for a seller, one mark each: items to take in or give back, money in cash.
 * Money the bank pays looks different, so nobody pays it out a second time.
 */
export function SellerWorkBadges({
  vendor,
  work,
  intakeOpen = true,
  className,
}: {
  vendor: VendorWithCalculations;
  work: SellerWork;
  /** Before the intake nothing is missing yet: the items are only announced */
  intakeOpen?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const { intake, giveBack, fee, money } = work;
  const MoneyIcon = money && MONEY_ICONS[money.kind];
  const byBank = money?.kind === 'transfer' || money?.kind === 'onTheWay';
  const nothing = intake + giveBack + fee === 0 && !money;
  if (nothing) {
    if (vendor.settlement === 'settled' || vendor.settlement === 'clear') {
      return (
        <Badge variant="success" className="gap-1.5 whitespace-nowrap">
          <CheckCircle2 className="h-3 w-3" />{' '}
          {t(vendor.settlement === 'clear' ? 'sellers.nothingOpen' : 'sellers.settled')}
        </Badge>
      );
    }
    return (
      <span className="whitespace-nowrap text-sm text-muted-foreground">
        {t(vendor.settlement === 'itemsLeft' ? 'sellers.onSale' : 'sellers.nothingHandedIn')}
      </span>
    );
  }
  const mark = 'gap-1.5 whitespace-nowrap font-medium tabular-nums';
  return (
    <span className={cn('inline-flex flex-wrap gap-1.5', className)}>
      {intake > 0 && (
        <Badge variant="outline" className={mark}>
          <PackageCheck className="h-3 w-3" />{' '}
          {t(intakeOpen ? 'sellers.work.intake' : 'sellers.work.announced', { count: intake })}
        </Badge>
      )}
      {fee > 0 && (
        <Badge variant="outline" className={mark}>
          <Coins className="h-3 w-3" /> {t('sellers.work.fee', { amount: formatPrice(fee) })}
        </Badge>
      )}
      {giveBack > 0 && (
        <Badge variant="outline" className={mark}>
          <HandHelping className="h-3 w-3" /> {t('sellers.work.return', { count: giveBack })}
        </Badge>
      )}
      {money && MoneyIcon && (
        <Badge
          variant={byBank ? 'secondary' : money.kind === 'collect' ? 'warning' : 'outline'}
          className={cn(mark, byBank && 'bg-primary/10 text-primary')}
          title={byBank ? t('settle.notInCash') : undefined}
        >
          <MoneyIcon className="h-3 w-3" />{' '}
          {money.amount === undefined
            ? t('sellers.work.settle')
            : t(`sellers.work.${money.kind}`, { amount: formatPrice(money.amount) })}
        </Badge>
      )}
    </span>
  );
}
