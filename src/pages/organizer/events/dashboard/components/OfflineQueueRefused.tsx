import { Notice } from '../../../../../components/ui/notice';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../../../components/ui/button';

type Props = {
  /** What the backend answered, e.g. "no access to this event" */
  message: string;
  /** Text of what waits, e.g. "3 offline actions are waiting." */
  pending: string;
  retry: () => void;
  /** Drops the queue; left out where it holds sales, which must not get lost */
  discard?: () => Promise<void>;
};

/**
 * The backend refuses to take what the device did offline, and trying again alone will
 * not change it (offlineMode.isPermanentRefusal): the team decides.
 */
export function OfflineQueueRefused({ message, pending, retry, discard }: Props) {
  const { t } = useTranslation('organizer');
  return (
    <Notice
      variant="destructive"
      title={pending}
      action={
        <>
          <Button variant="outline" size="sm" onClick={retry}>
            {t('offlineQueue.retry')}
          </Button>
          {discard && (
            <ConfirmDialog
              trigger={
                <Button variant="ghost" size="sm">
                  {t('offlineQueue.discard')}
                </Button>
              }
              title={t('offlineQueue.discardTitle')}
              description={t('offlineQueue.discardText')}
              confirmLabel={t('offlineQueue.discard')}
              onConfirm={() => void discard()}
              destructive
            />
          )}
        </>
      }
    >
      {t('offlineQueue.refused', { message })}
    </Notice>
  );
}
