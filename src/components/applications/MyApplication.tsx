import { useTranslation } from 'react-i18next';
import type { Id } from '../../lib/api/types';
import { Notice } from '../ui/notice';
import { STATUS_LOOK, type PendingStatus } from './applicationStatus';
import { WithdrawButton } from './WithdrawButton';

/** The personal words of the team, as in the mail (#486). */
export function TeamAnswer({ text }: { text?: string }) {
  const { t } = useTranslation('events');
  if (!text) return null;
  return (
    <p className="mt-1.5 whitespace-pre-line text-foreground [overflow-wrap:anywhere]">
      {t('application.answer', { text })}
    </p>
  );
}

/** Where the own application stands, on the page of the bazaar (#419). */
export function MyApplication({
  event,
  status,
  answer,
}: {
  event: { _id: Id<'events'>; title: string };
  status: PendingStatus;
  /** What the team wrote with its decision */
  answer?: string;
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
      <TeamAnswer text={answer} />
    </Notice>
  );
}
