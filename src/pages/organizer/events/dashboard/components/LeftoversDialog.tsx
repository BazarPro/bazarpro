import { useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { useChange } from '../../../../../hooks/useChange';
import { api } from '../../../../../lib/api/functions';
import { useMutation } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import type { ProductWithStatus } from './inventoryTypes';

const MAX_LISTED_ITEMS = 8;

export type LeftoversAction = 'return' | 'donate';

/**
 * Asks before everything left over after the bazaar goes at once: back to the sellers (#305),
 * or what they released to the good cause (#423).
 */
export function LeftoversDialog({
  eventId,
  action,
  items: current,
  undoEnabled,
  sellerName,
  purpose,
  onClose,
}: {
  eventId: Id<'events'>;
  /** Closed without one */
  action: LeftoversAction | null;
  items: ProductWithStatus[];
  /** Single returns can be taken back (flag allow_undo_inventory_actions) */
  undoEnabled: boolean;
  /** Only this seller's items, who stands at the table (#468) */
  sellerName?: string;
  /** What the bazaar gives donations to */
  purpose?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation(['organizer', 'leftovers']);
  const returnAll = useMutation(api.eventProducts.returnLeftovers);
  const donateAll = useMutation(api.donations.confirm);
  const { run, busy } = useChange();
  // Texts and items stay while the dialog fades out: without an action the page gives others
  const [kept, setKept] = useState({ action: 'return' as LeftoversAction, items: current });
  if (action && (action !== kept.action || current !== kept.items)) {
    setKept({ action, items: current });
  }
  const { action: shown, items } = kept;
  const count = items.length;

  const confirm = async (e: MouseEvent) => {
    // Open while saving, so a double click does not ask twice
    e.preventDefault();
    const args = { eventId, productIds: items.map((item) => item._id) };
    const done = await run(async () => {
      if (shown === 'donate') {
        const { donatedCount } = await donateAll(args);
        toast.success(t('leftovers:team.allDone', { count: donatedCount }));
      } else {
        const { returnedCount } = await returnAll(args);
        toast.success(t('products.leftoversReturned', { count: returnedCount }));
      }
    });
    if (done) onClose();
  };

  const missing = items.filter((item) => item.missing).length;
  const sellers =
    sellerName ??
    t('products.leftoverSellers', { count: new Set(items.map((item) => item.vendorId)).size });
  const texts: { title: string; description: string; confirmLabel: string; more: ReactNode } =
    shown === 'donate'
      ? {
          title: t('leftovers:team.allTitle', { count }),
          description: t('leftovers:team.allText'),
          confirmLabel: t('leftovers:team.allConfirm'),
          more: (
            <>
              {purpose && (
                <p className="break-words text-sm">{t('leftovers:team.purpose', { purpose })}</p>
              )}
              <ul className="space-y-1 text-sm text-muted-foreground">
                {items.slice(0, MAX_LISTED_ITEMS).map((item) => (
                  <li key={item._id} className="truncate">
                    {item.title}
                  </li>
                ))}
                {count > MAX_LISTED_ITEMS && (
                  <li>{t('leftovers:team.more', { count: count - MAX_LISTED_ITEMS })}</li>
                )}
              </ul>
            </>
          ),
        }
      : {
          title: t('products.returnLeftoversTitle', { count }),
          description: t('products.returnLeftoversText', { sellers }),
          confirmLabel: t('products.returnLeftoversConfirm'),
          more: (
            <p className="text-sm text-muted-foreground">
              {!sellerName && `${t('products.returnLeftoversPickup')} `}
              {undoEnabled && t('products.returnLeftoversUndo')}
              {missing > 0 && ` ${t('missing.stillMarked', { count: missing })}`}
            </p>
          ),
        };

  return (
    <ConfirmDialog
      open={action !== null}
      onOpenChange={(next) => !next && !busy && onClose()}
      title={texts.title}
      description={texts.description}
      confirmLabel={texts.confirmLabel}
      loading={busy}
      disabled={count === 0}
      onConfirm={confirm}
    >
      {texts.more}
    </ConfirmDialog>
  );
}
