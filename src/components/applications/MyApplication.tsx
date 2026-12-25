import { useTranslation } from 'react-i18next';
import type { Id } from '../../lib/api/types';
import { Notice } from '../ui/notice';
import { STATUS_LOOK, type PendingStatus } from './applicationStatus';
import { WithdrawButton } from './WithdrawButton';

/** Where the own application stands, on the page of the bazaar (#419). */
export function MyApplication({
  event,
  status,
}: {
  event: { _id: Id<'events'>; title: string };
  status: PendingStatus;
}) {
  const { t } = useTranslation('events');
  return (
    <Notice
      icon={STATUS_LOOK[status].icon}
      variant={status === 'waiting' ? 'warning' : 'default'}
      title={t(`application.status.${status}`)}
      data-testid="my-application"
      action={status !== 'declined' && <WithdrawButton event={event} />}
    >
      {t(`application.text.${status}`)}
    </Notice>
  );
}
