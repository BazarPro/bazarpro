import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useApiClient } from '../../lib/api/react';
import type { Id, PayoutOverview } from '../../lib/api/types';
import { cashPieces, piecesText } from '../../lib/cashPieces';
import { printPages, type PayoutPrint } from '../../lib/payoutPrints';
import { openCashPayouts } from '../../lib/payouts';
import { fileSlug } from '../../lib/pdfTable';
import { savePdf } from '../../lib/saveFile';
import { formatDateTimeDE, formatPrice } from '../../lib/utils';
import { useChange } from '../../hooks/useChange';
import { useNowPassing } from '../../hooks/useNowPassing';
import { PrintFrame } from '../print/PrintDialog';
import { usePrintLibrary } from '../print/usePrintLibrary';
import { Label } from '../ui/label';
import { Notice } from '../ui/notice';
import { Switch } from '../ui/switch';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { Figures } from './Figures';
import { UndecidedNotice } from './UndecidedNotice';

const PRINTS: PayoutPrint[] = ['labels', 'list', 'money'];

const loadLibrary = async () => {
  const [{ buildPayoutPdf }, { previewPage }] = await Promise.all([
    import('../../lib/payoutPrintsPdf'),
    import('../../lib/pdfPreview'),
  ]);
  return { buildPayoutPdf, previewPage };
};

/**
 * Labels for the envelopes with cash, a list to sign (#429) and the notes and coins to fetch,
 * all from openCashPayouts, so they have the same people in the same order. Printing changes
 * nothing.
 */
export function CashPrintDialog({
  eventId,
  overview,
  open,
  onOpenChange,
}: {
  eventId: Id<'events'>;
  overview: PayoutOverview;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('organizer');
  const client = useApiClient();
  const [print, setPrint] = useState<PayoutPrint>('labels');
  const [options, setOptions] = useState({ name: true, amount: true });
  const [page, setPage] = useState(0);
  const { run, busy } = useChange();
  const { library: pdf, error } = usePrintLibrary(loadLibrary, open);
  const now = useNowPassing([overview.endDate]);
  const { payouts, count, total } = openCashPayouts(overview);
  const pages = useMemo(() => printPages(print, overview, options), [print, overview, options]);
  const shown = Math.min(page, Math.max(0, pages.length - 1));
  const sheet = useMemo(
    () => pdf && pages[shown] && pdf.previewPage(pdf.buildPayoutPdf([pages[shown]])),
    [pdf, pages, shown]
  );
  // Changed to cash after the file for the bank was made: the money may be on its way
  const exported = payouts.filter((payout) => payout.exportedAt !== undefined);

  const download = () =>
    run(async () => {
      // What is open right now, not when the dialog opened
      const latest = await client.query(api.payouts.getOverview, { eventId });
      await savePdf(
        pdf!.buildPayoutPdf(printPages(print, latest, options)),
        `${fileSlug(t(`payouts.print.${print}File`), latest.title)}.pdf`
      );
    });

  return (
    <PrintFrame
      open={open}
      onOpenChange={onOpenChange}
      title={t('payouts.print.title')}
      text={t('payouts.print.text')}
      sheet={sheet}
      pages={pages.length}
      page={shown}
      onPageChange={setPage}
      hint={t(`payouts.print.${print}Hint`)}
      error={error}
      empty={count === 0 && <Notice>{t('payouts.none')}</Notice>}
      busy={busy}
      onDownload={() => void download()}
    >
      <Figures count={t('payouts.print.payouts', { count })} total={`${formatPrice(total)} €`}>
        {t('payouts.print.asOf', { time: formatDateTimeDE(overview.asOf) })}
      </Figures>
      {overview.endDate > now && <Notice variant="warning">{t('payouts.print.notOver')}</Notice>}
      <UndecidedNotice eventId={eventId} overview={overview} />
      {exported.length > 0 && (
        <Notice variant="warning">
          {t('payouts.print.exported', {
            count: exported.length,
            sellers: exported
              .map((payout) =>
                payout.sellerNumber !== undefined
                  ? t('cash.sellerNumber', { number: payout.sellerNumber })
                  : payout.name
              )
              .join(', '),
          })}
        </Notice>
      )}

      {count > 0 && (
        <Tabs
          value={print}
          onValueChange={(value) => {
            setPrint(value as PayoutPrint);
            setPage(0);
          }}
        >
          <TabsList className="grid h-auto w-full" aria-label={t('payouts.print.which')}>
            {PRINTS.map((option) => (
              <TabsTrigger key={option} value={option} className="min-h-9">
                {t(`payouts.print.${option}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      {count > 0 &&
        print === 'labels' &&
        (['name', 'amount'] as const).map((option) => (
          <div key={option} className="flex items-center justify-between gap-3">
            <Label htmlFor={`payout-print-${option}`} className="cursor-pointer">
              {t(`payouts.print.${option}Option`)}
            </Label>
            <Switch
              id={`payout-print-${option}`}
              checked={options[option]}
              onCheckedChange={(checked) => setOptions({ ...options, [option]: !!checked })}
            />
          </div>
        ))}
      {count > 0 && print === 'money' && (
        <ul className="divide-y rounded-lg border text-sm tabular-nums" data-testid="cash-pieces">
          {cashPieces(payouts).map(({ value, number }) => (
            <li key={value} className="flex items-baseline gap-2 px-3 py-1.5">
              <span className="w-12 shrink-0 text-right font-semibold">{number} ×</span>
              <span className="flex-1">{piecesText(value)}</span>
              <span className="text-muted-foreground">{formatPrice((number * value) / 100)} €</span>
            </li>
          ))}
        </ul>
      )}
    </PrintFrame>
  );
}
