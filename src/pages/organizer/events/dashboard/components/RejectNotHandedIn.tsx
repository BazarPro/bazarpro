import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { useChange } from '../../../../../hooks/useChange';
import { api } from '../../../../../lib/api/functions';
import { useMutation } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import type { ProductWithStatus } from './inventoryTypes';

/** Turning down what was not handed in on time, of one seller or of the whole bazaar */
export function RejectNotHandedIn({
  eventId,
  sellerId,
  items,
  open,
  onOpenChange,
}: {
  eventId: Id<'events'>;
  /** Only this seller's items */
  sellerId?: Id<'users'>;
  /** Announced items nobody handed in */
  items: ProductWithStatus[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('organizer');
  const reject = useMutation(api.eventProducts.rejectNotHandedIn);
  const { run, busy } = useChange();
  const sellers = new Set(items.map((item) => item.vendorId)).size;

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => (next || !busy) && onOpenChange(next)}
      title={t('products.rejectTitle', { count: items.length })}
      description={t('products.rejectText')}
      confirmLabel={t('products.rejectConfirm')}
      destructive
      loading={busy}
      disabled={items.length === 0}
      onConfirm={(e) => {
        // Open while saving, so a double click does not ask twice
        e.preventDefault();
        void run(async () => {
          const { rejectedCount } = await reject({
            eventId,
            vendorId: sellerId,
            productIds: items.map((item) => item._id),
          });
          toast.success(t('products.notHandedInRejected', { count: rejectedCount }));
          onOpenChange(false);
        });
      }}
    >
      <p className="text-sm text-muted-foreground">
        {t('products.rejectMail', { count: sellers })} {t('products.rejectUndoHint')}
      </p>
    </ConfirmDialog>
  );
}
