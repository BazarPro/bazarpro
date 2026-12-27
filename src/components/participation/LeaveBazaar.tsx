import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { ConfirmDialog } from '../ui/confirm-dialog';

/** The seller gives up their place at a bazaar, after asking once. */
export function LeaveBazaar({
  event,
  trigger,
}: {
  event: { _id: Id<'events'>; title: string };
  trigger: ReactNode;
}) {
  const { t } = useTranslation('events');
  const leaveEvent = useMutation(api.events.leaveEvent);
  const leave = async () => {
    try {
      await leaveEvent({ eventId: event._id });
      toast.success(t('search.left', { event: event.title }));
    } catch (error) {
      console.error(error);
      toast.error(t('search.leaveFailed'), {
        description: getUserFacingErrorMessage(error, { fallback: t('search.unknownError') }),
      });
    }
  };
  return (
    <ConfirmDialog
      trigger={trigger}
      title={t('search.leaveTitle')}
      description={t('search.leaveConfirm', { event: event.title })}
      confirmLabel={t('search.leave')}
      onConfirm={leave}
      destructive
    />
  );
}
