import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { EventApplication, Id } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { ConfirmDialog } from '../ui/confirm-dialog';
import { Label } from '../ui/label';
import { Textarea } from '../ui/text-area';
import { TextLength } from '../ui/text-length';
import { TEXT_LIMITS } from '../../shared/textLimits';

export type Decision = 'accept' | 'wait' | 'decline';

/** Asks before a decision, as everyone concerned gets a mail; with a few words on demand. */
export function DecisionDialog({
  eventId,
  decision,
  applications,
  onClose,
  onDone,
}: {
  eventId: Id<'events'>;
  /** undefined: closed */
  decision?: Decision;
  applications: EventApplication[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation('organizer');
  const decide = useMutation(api.eventApplications.decide);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  // The texts stay while the dialog fades out
  const [shown, setShown] = useState<Decision>('accept');
  useEffect(() => {
    if (!decision) return;
    setShown(decision);
    setMessage('');
  }, [decision]);
  const count = applications.length;
  const names = applications
    .slice(0, 3)
    .map((application) => application.name || application.email)
    .join(', ');

  const confirm = async () => {
    setSaving(true);
    try {
      await decide({
        eventId,
        applicationIds: applications.map((application) => application._id),
        decision: shown,
        ...(shown !== 'accept' && message.trim() && { message: message.trim() }),
      });
      toast.success(t(`applications.${shown}.done`, { count }));
      onDone();
      onClose();
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ConfirmDialog
      open={!!decision}
      onOpenChange={(open) => !open && !saving && onClose()}
      title={t(`applications.${shown}.title`, { count })}
      description={
        <>
          <p className="break-words font-medium text-foreground">
            {count > 3 ? t('applications.andMore', { names, count: count - 3 }) : names}
          </p>
          <p className="mt-1">{t(`applications.${shown}.text`, { count })}</p>
        </>
      }
      confirmLabel={t(`applications.${shown}.confirm`)}
      loading={saving}
      disabled={count === 0}
      onConfirm={(event) => {
        // Stays open until it is saved
        event.preventDefault();
        void confirm();
      }}
    >
      {shown !== 'accept' && (
        <div className="space-y-1.5">
          <Label htmlFor="decision-message">{t('applications.message')}</Label>
          <Textarea
            id="decision-message"
            value={message}
            maxLength={TEXT_LIMITS.applicationMessage}
            rows={3}
            placeholder={t(`applications.${shown}.placeholder`)}
            onChange={(event) => setMessage(event.target.value)}
          />
          <TextLength value={message} limit="applicationMessage" />
        </div>
      )}
    </ConfirmDialog>
  );
}
