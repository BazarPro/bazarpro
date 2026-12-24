import { Notice } from '../../components/ui/notice';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Megaphone, PackageOpen, UserMinus } from 'lucide-react';
import { toast } from 'sonner';
import { useMutation } from '../../lib/api/react';
import { api } from '../../lib/api/functions';
import type { Id } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { Button } from '../ui/button';
import { ConfirmDialog } from '../ui/confirm-dialog';
import { Label } from '../ui/label';
import { Textarea } from '../ui/text-area';

/** Longest message, as the backend takes it (`MAX_UNREGISTER_MESSAGE`) */
const MAX_MESSAGE = 1000;

/**
 * Above the seller list filtered to sellers without items (#304): how many they are, and
 * for the organizer a reminder to them all or unregistering them all, e.g. so their
 * places at a full bazaar become free.
 */
export function SellersWithoutItems({
  eventId,
  count,
  canAct,
  over,
  onRemind,
}: {
  eventId: Id<'events'>;
  count: number;
  /** The organizer; helpers only see the list */
  canAct: boolean;
  /** Nobody is unregistered after the bazaar */
  over: boolean;
  onRemind: () => void;
}) {
  const { t } = useTranslation('organizer');
  const unregister = useMutation(api.eventSeller.removeSellersWithoutItems);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  if (count === 0) {
    return <Notice variant="success">{t('sellers.withoutItemsNone')}</Notice>;
  }

  const confirm = async (event: React.MouseEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const removed = await unregister({ eventId, message: message.trim() || undefined });
      toast.success(
        removed > 0 ? t('sellers.unregistered', { count: removed }) : t('sellers.unregisteredNone')
      );
      setOpen(false);
      setMessage('');
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Notice
        variant="warning"
        icon={PackageOpen}
        title={t('sellers.withoutItemsCount', { count })}
        data-testid="sellers-without-items"
        action={
          canAct && (
            <>
              <Button variant="outline" className="gap-2" onClick={onRemind}>
                <Megaphone className="h-4 w-4" /> {t('sellers.remindWithoutItems')}
              </Button>
              <Button
                variant="danger"
                className="gap-2"
                disabled={over}
                onClick={() => setOpen(true)}
              >
                <UserMinus className="h-4 w-4" /> {t('sellers.unregisterWithoutItems')}
              </Button>
            </>
          )
        }
      >
        {t('sellers.withoutItemsHint')}
      </Notice>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('sellers.unregisterTitle', { count })}
        description={t('sellers.unregisterText')}
        confirmLabel={t('sellers.unregisterConfirm', { count })}
        onConfirm={confirm}
        destructive
        loading={busy}
        disabled={busy}
      >
        <div className="space-y-2">
          <Label htmlFor="unregister-message">{t('sellers.unregisterMessage')}</Label>
          <Textarea
            id="unregister-message"
            rows={3}
            maxLength={MAX_MESSAGE}
            value={message}
            placeholder={t('sellers.unregisterMessagePlaceholder')}
            onChange={(event) => setMessage(event.target.value)}
          />
        </div>
      </ConfirmDialog>
    </>
  );
}
