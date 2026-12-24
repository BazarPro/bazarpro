import { useState } from 'react';
import { useApiClient } from '../../../../../lib/api/react';
import { Archive, FileDown, FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { InfoTip } from '../../../../../components/ui/info-tip';
import { api } from '../../../../../lib/api/functions';
import type { Id } from '../../../../../lib/api/types';
import { Button } from '../../../../../components/ui/button';
import { getUserFacingErrorMessage } from '../../../../../lib/errors';
import { downloadSettlementCsv, downloadSettlementPdf } from '../../../../../lib/settlementExport';

/**
 * Download of the settlement for the organizers' records (§ 147 AO). Loads the data on
 * click, so the file always has the latest state.
 */
export function SettlementExportCard({
  eventId,
  incomplete,
}: {
  eventId: Id<'events'>;
  /** Sales of this device are not booked yet and would be missing */
  incomplete?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const client = useApiClient();
  const [busy, setBusy] = useState(false);

  const download = async (format: 'pdf' | 'sellers' | 'sales') => {
    setBusy(true);
    try {
      const settlement = await client.query(api.settlement.getExport, { eventId });
      if (format === 'pdf') await downloadSettlementPdf(settlement);
      else await downloadSettlementCsv(settlement, format);
    } catch (error) {
      toast.error(t('export.failed'), { description: getUserFacingErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
      <h2 className="mb-1 flex items-start gap-2 text-lg font-semibold">
        <Archive className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" /> {t('export.cardTitle')}
        <InfoTip>{t('export.cardText')}</InfoTip>
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">
        {t(incomplete ? 'export.incomplete' : 'export.cardShort')}
      </p>
      <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
        <Button
          variant="outline"
          className="h-auto min-h-10 gap-2 whitespace-normal"
          disabled={busy || incomplete}
          onClick={() => download('pdf')}
        >
          <FileDown className="h-4 w-4" /> {t('export.pdf')}
        </Button>
        <Button
          variant="outline"
          className="h-auto min-h-10 gap-2 whitespace-normal"
          disabled={busy || incomplete}
          onClick={() => download('sellers')}
        >
          <FileSpreadsheet className="h-4 w-4" /> {t('export.csvSellers')}
        </Button>
        <Button
          variant="outline"
          className="h-auto min-h-10 gap-2 whitespace-normal"
          disabled={busy || incomplete}
          onClick={() => download('sales')}
        >
          <FileSpreadsheet className="h-4 w-4" /> {t('export.csvSales')}
        </Button>
      </div>
    </section>
  );
}
