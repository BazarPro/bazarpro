import { useMemo, useState } from 'react';
import { FileDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useApiClient } from '../../lib/api/react';
import type { Id, PayoutOverview } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { printPages, type PayoutPrint } from '../../lib/payoutPrints';
import { openCashPayouts } from '../../lib/payouts';
import { fileSlug } from '../../lib/pdfTable';
import { formatDateTimeDE, formatPrice } from '../../lib/utils';
import { useNowPassing } from '../../hooks/useNowPassing';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Label } from '../ui/label';
import { Notice } from '../ui/notice';
import { Switch } from '../ui/switch';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { Figures } from './Figures';
import { PrintedPage } from './PrintedPage';
import { UndecidedNotice } from './UndecidedNotice';

const PRINTS: PayoutPrint[] = ['labels', 'list'];

/**
 * Labels for the envelopes with cash and a list to sign (#429), both from openCashPayouts, so
 * they have the same people in the same order. Printing changes nothing.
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
  const [busy, setBusy] = useState(false);
  const now = useNowPassing([overview.endDate]);
  const { payouts, count, total } = openCashPayouts(overview);
  const pages = useMemo(() => printPages(print, overview, options), [print, overview, options]);
  // Changed to cash after the file for the bank was made: the money may be on its way
  const exported = payouts.filter((payout) => payout.exportedAt !== undefined);

  const download = async () => {
    setBusy(true);
    try {
      // What is open right now, not when the dialog opened
      const latest = await client.query(api.payouts.getOverview, { eventId });
      const { downloadPayoutPdf } = await import('../../lib/payoutPrintsPdf');
      await downloadPayoutPdf(
        printPages(print, latest, options),
        fileSlug(t(`payouts.print.${print}File`), latest.title)
      );
    } catch (error) {
      toast.error(t('payouts.print.failed'), { description: getUserFacingErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('payouts.print.title')}</DialogTitle>
          <DialogDescription>{t('payouts.print.text')}</DialogDescription>
        </DialogHeader>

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
          <>
            <Tabs value={print} onValueChange={(value) => setPrint(value as PayoutPrint)}>
              <TabsList className="h-auto w-full">
                {PRINTS.map((option) => (
                  <TabsTrigger
                    key={option}
                    value={option}
                    className="min-h-9 whitespace-normal leading-tight"
                    aria-controls="payout-print-preview"
                  >
                    {t(`payouts.print.${option}`)}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            {print === 'labels' && (
              <div className="grid gap-3 sm:grid-cols-2 sm:gap-8">
                {(['name', 'amount'] as const).map((option) => (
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
              </div>
            )}
            <div
              id="payout-print-preview"
              role="tabpanel"
              tabIndex={0}
              aria-label={t(`payouts.print.${print}`)}
              className="max-h-[40dvh] space-y-3 overflow-y-auto rounded-xl border bg-muted p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="payout-preview"
            >
              {pages.map((page, index) => (
                <PrintedPage
                  key={index}
                  page={page}
                  label={t('payouts.print.page', { page: index + 1, pages: pages.length })}
                  className="rounded-sm shadow-sm"
                />
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{t(`payouts.print.${print}Hint`)}</p>
          </>
        )}

        <DialogFooter>
          <Button disabled={busy || count === 0} onClick={download}>
            <FileDown /> {t('payouts.print.download')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
