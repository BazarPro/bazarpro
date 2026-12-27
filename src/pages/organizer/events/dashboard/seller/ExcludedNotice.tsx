import { useState } from 'react';
import { Ban, UserCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ExclusionDialog } from '../../../../../components/participation/ExclusionDialog';
import { Button } from '../../../../../components/ui/button';
import { Notice } from '../../../../../components/ui/notice';
import type { Id, VendorWithCalculations } from '../../../../../lib/api/types';
import { formatDateTimeDE } from '../../../../../lib/utils';

/** The organizer took the seller out of the bazaar: since when, why, and the way back in */
export function ExcludedNotice({
  eventId,
  vendor,
  canReadmit,
}: {
  eventId: Id<'events'>;
  vendor: VendorWithCalculations;
  canReadmit: boolean;
}) {
  const { t } = useTranslation('organizer');
  const [open, setOpen] = useState(false);
  const { excluded } = vendor;
  return (
    <>
      {excluded && (
        <Notice
          variant="warning"
          icon={Ban}
          title={t('products.excludedNotice', { time: formatDateTimeDE(excluded.excludedAt) })}
          action={
            canReadmit && (
              <Button variant="outline" size="sm" className="gap-2" onClick={() => setOpen(true)}>
                <UserCheck className="h-4 w-4" /> {t('sellers.readmit')}
              </Button>
            )
          }
        >
          {excluded.reason && t('participation.reasonQuoted', { reason: excluded.reason })}
        </Notice>
      )}
      <ExclusionDialog
        eventId={eventId}
        seller={vendor}
        mode={open ? 'readmit' : null}
        onOpenChange={setOpen}
      />
    </>
  );
}
