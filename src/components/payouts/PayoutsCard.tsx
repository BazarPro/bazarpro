import { useState, type ReactNode } from 'react';
import { ArrowRight, Banknote, HandCoins, Landmark, Printer, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api/functions';
import { useOptionalQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { openCashPayouts, openTransfers, undecidedPayouts } from '../../lib/payouts';
import { formatPrice } from '../../lib/utils';
import { Button } from '../ui/button';
import { InfoTip } from '../ui/info-tip';
import { CashPrintDialog } from './CashPrintDialog';
import { UndecidedNotice } from './UndecidedNotice';

function Way({
  icon: Icon,
  title,
  text,
  more,
  children,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  more?: string | false;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-4">
      <div className="flex items-start gap-3">
        <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 text-sm tabular-nums">
          <h3 className="text-base font-semibold">{title}</h3>
          <p className="text-muted-foreground">{text}</p>
          {more && <p className="text-muted-foreground">{more}</p>}
        </div>
      </div>
      <div className="mt-auto flex flex-wrap gap-2 *:h-auto *:min-h-10 *:flex-1 *:whitespace-normal">
        {children}
      </div>
    </div>
  );
}

/**
 * The money of the sellers on the settlement page, by the way they get it: in cash at the
 * table with its prints, or by bank transfer with the files for it.
 */
export function PayoutsCard({
  eventId,
  incomplete,
  children,
  footer,
}: {
  eventId: Id<'events'>;
  /** Sales of this device are not booked yet and would be missing */
  incomplete?: boolean;
  /** Above the two ways, e.g. how many are settled; keeps the card when nobody gets money */
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useTranslation('organizer');
  const overview = useOptionalQuery(api.payouts.getOverview, { eventId });
  const [printing, setPrinting] = useState(false);
  const anyone = !!overview && overview.payouts.length > 0;
  if (!anyone && !children) return null;

  const cash = overview && openCashPayouts(overview);
  const fresh = overview && openTransfers(overview, false);
  const all = overview && openTransfers(overview, true);
  const undecided = overview ? undecidedPayouts(overview).count : 0;
  // "Nothing open" would be wrong while money waits for somebody's answer
  const summary = ({ count, total }: { count: number; total: number }) =>
    count > 0
      ? t('payouts.open', { count, amount: formatPrice(total) })
      : t(undecided > 0 ? 'payouts.nobodyYet' : 'payouts.none');
  const onTheWay = all && fresh ? all.count - fresh.count : 0;

  return (
    <section
      className="space-y-4 rounded-xl border bg-card p-5 shadow-xs sm:p-6"
      aria-labelledby="payouts-title"
    >
      <h2 id="payouts-title" className="flex items-start gap-2 text-lg font-semibold">
        <HandCoins aria-hidden className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
        {t('payouts.title')}
        <InfoTip className="mt-1">{t('cash.settlementsInfo')}</InfoTip>
      </h2>
      {children}
      {incomplete && anyone && (
        <p className="text-sm text-muted-foreground">{t('export.incomplete')}</p>
      )}
      {!incomplete && undecided > 0 && <UndecidedNotice eventId={eventId} overview={overview!} />}
      {anyone && cash && fresh && all && (
        <div className="grid gap-4 md:grid-cols-2">
          <Way icon={Banknote} title={t('payouts.inCash')} text={summary(cash)}>
            {/* A plain button while it is off: a link cannot be disabled */}
            <Button variant="outline" disabled={incomplete} onClick={() => setPrinting(true)}>
              <Printer /> {t('payouts.printButton')}
            </Button>
          </Way>
          {overview.bankTransfer && (
            <Way
              icon={Landmark}
              title={t('payouts.byTransfer')}
              text={summary(all)}
              more={
                onTheWay > 0 &&
                t('payouts.onTheWay', {
                  count: onTheWay,
                  amount: formatPrice(
                    (Math.round(all.total * 100) - Math.round(fresh.total * 100)) / 100
                  ),
                })
              }
            >
              <Button asChild variant="outline">
                <Link to={`/events/view/${eventId}/transfers`}>
                  {t('payouts.toTransfers')} <ArrowRight />
                </Link>
              </Button>
            </Way>
          )}
        </div>
      )}
      {footer}
      {anyone && (
        <CashPrintDialog
          eventId={eventId}
          overview={overview}
          open={printing}
          onOpenChange={setPrinting}
        />
      )}
    </section>
  );
}
