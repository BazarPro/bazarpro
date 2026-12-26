import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { useMutation } from '../../../../../lib/api/react';
import { api } from '../../../../../lib/api/functions';
import type { Id } from '../../../../../lib/api/types';
import { getUserFacingErrorMessage } from '../../../../../lib/errors';
import type { ProductWithStatus } from './inventoryTypes';

const MAX_LISTED_ITEMS = 8;

/** Asks before recording every released item left over as a donation at once (#423). */
export function DonateLeftoversDialog({
  eventId,
  items,
  purpose,
  open,
  onOpenChange,
}: {
  eventId: Id<'events'>;
  items: ProductWithStatus[];
  /** What the bazaar gives them to */
  purpose?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('leftovers');
  const confirm = useMutation(api.donations.confirm);
  const [saving, setSaving] = useState(false);

  const handleConfirm = async (e: React.MouseEvent) => {
    // Open while saving, so a double click does not ask twice
    e.preventDefault();
    setSaving(true);
    try {
      const { donatedCount } = await confirm({ eventId, productIds: items.map((p) => p._id) });
      toast.success(t('team.allDone', { count: donatedCount }));
      onOpenChange(false);
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && !saving && onOpenChange(false)}
      title={t('team.allTitle', { count: items.length })}
      description={t('team.allText')}
      confirmLabel={t('team.allConfirm')}
      loading={saving}
      disabled={items.length === 0}
      onConfirm={handleConfirm}
    >
      {purpose && <p className="break-words text-sm">{t('team.purpose', { purpose })}</p>}
      <ul className="space-y-1 text-sm text-muted-foreground">
        {items.slice(0, MAX_LISTED_ITEMS).map((item) => (
          <li key={item._id} className="truncate">
            {item.title}
          </li>
        ))}
        {items.length > MAX_LISTED_ITEMS && (
          <li>{t('team.more', { count: items.length - MAX_LISTED_ITEMS })}</li>
        )}
      </ul>
    </ConfirmDialog>
  );
}
