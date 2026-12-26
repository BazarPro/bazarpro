import { useState } from 'react';
import { Banknote, HandCoins, Landmark, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useOptionalQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { openCashPayouts, openTransfers, undecidedPayouts } from '../../lib/payouts';
import { formatPrice } from '../../lib/utils';
import { Button } from '../ui/button';
import { InfoTip } from '../ui/info-tip';
import { CashPrintDialog } from './CashPrintDialog';
import { TransferDialog } from './TransferDialog';
import { UndecidedNotice } from './UndecidedNotice';

function Way({
  icon: Icon,
  title,
  text,
  button,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  button: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-4">
      <div className="flex items-start gap-3">
        <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0">
          <h3 className="font-semibold">{title}</h3>
          <p className="text-sm text-muted-foreground tabular-nums">{text}</p>
        </div>
      </div>
      <Button
        variant="outline"
        className="mt-auto h-auto min-h-10 whitespace-normal"
        disabled={disabled}
        onClick={onClick}
      >
        {button}
      </Button>
    </div>
  );
}

/**
 * Preparing the open payouts on the settlement page: prints for cash, and the file for the
 * bank where the bazaar offers transfers. Not shown while nobody gets money.
 */
export function PayoutsCard({
  eventId,
  incomplete,
}: {
  eventId: Id<'events'>;
  /** Sales of this device are not booked yet and would be missing */
  incomplete?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const overview = useOptionalQuery(api.payouts.getOverview, { eventId });
  const [dialog, setDialog] = useState<'cash' | 'transfer' | null>(null);
  if (!overview || overview.payouts.length === 0) return null;

  const cash = openCashPayouts(overview);
  const transfers = openTransfers(overview, true);
  const undecided = undecidedPayouts(overview).count;
  // "Nothing open" would be wrong while money waits for somebody's answer
  const summary = ({ count, total }: { count: number; total: number }) =>
    count > 0
      ? t('payouts.open', { count, amount: formatPrice(total) })
      : t(undecided > 0 ? 'payouts.nobodyYet' : 'payouts.none');

  return (
    <section
      className="rounded-xl border bg-card p-5 shadow-xs sm:p-6"
      aria-labelledby="payouts-title"
    >
      <h2 id="payouts-title" className="mb-1 flex items-start gap-2 text-lg font-semibold">
        <HandCoins aria-hidden className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
        {t('payouts.title')}
        <InfoTip className="mt-1">{t('payouts.info')}</InfoTip>
      </h2>
      {incomplete && <p className="text-sm text-muted-foreground">{t('export.incomplete')}</p>}
      {!incomplete && undecided > 0 && (
        <div className="mt-3">
          <UndecidedNotice eventId={eventId} overview={overview} />
        </div>
      )}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Way
          icon={Banknote}
          title={t('payouts.inCash')}
          text={summary(cash)}
          button={t('payouts.printButton')}
          disabled={incomplete}
          onClick={() => setDialog('cash')}
        />
        {overview.bankTransfer && (
          <Way
            icon={Landmark}
            title={t('payouts.byTransfer')}
            text={summary(transfers)}
            button={t('payouts.transferButton')}
            disabled={incomplete}
            onClick={() => setDialog('transfer')}
          />
        )}
      </div>
      <CashPrintDialog
        eventId={eventId}
        overview={overview}
        open={dialog === 'cash'}
        onOpenChange={(open) => setDialog(open ? 'cash' : null)}
      />
      {overview.bankTransfer && (
        <TransferDialog
          eventId={eventId}
          overview={overview}
          open={dialog === 'transfer'}
          onOpenChange={(open) => setDialog(open ? 'transfer' : null)}
        />
      )}
    </section>
  );
}
