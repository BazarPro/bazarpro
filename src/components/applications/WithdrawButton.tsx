import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { Button } from '../ui/button';
import { ConfirmDialog } from '../ui/confirm-dialog';

/** Takes the own application back, after asking. */
export function WithdrawButton({
  event,
  className,
}: {
  event: { _id: Id<'events'>; title: string };
  className?: string;
}) {
  const { t } = useTranslation('events');
  const withdraw = useMutation(api.eventApplications.withdraw);
  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline" className={className}>
          {t('application.withdraw')}
        </Button>
      }
      title={t('application.withdrawTitle')}
      description={t('application.withdrawText', { event: event.title })}
      confirmLabel={t('application.withdraw')}
      destructive
      onConfirm={() => {
        withdraw({ eventId: event._id })
          .then(() => toast.success(t('application.withdrawn')))
          .catch((error: unknown) => toast.error(getUserFacingErrorMessage(error)));
      }}
    />
  );
}
