import { useState } from 'react';
import { toast } from 'sonner';
import { Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { Button } from '../ui/button';
import { Notice } from '../ui/notice';
import { ReasonDialog } from './ReasonDialog';

/** For administrators on the pages of a bazaar that waits for its approval. */
export function EventReviewNotice({
  eventId,
  className,
}: {
  eventId: Id<'events'>;
  className?: string;
}) {
  const { t } = useTranslation('admin');
  const approveEvent = useMutation(api.events.approveEventForAdmin);
  const rejectEvent = useMutation(api.events.rejectEventForAdmin);
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);

  const approve = async () => {
    setApproving(true);
    try {
      await approveEvent({ eventId });
      toast.success(t('events.approved'));
    } catch (error) {
      toast.error(t('events.error'), { description: getUserFacingErrorMessage(error) });
    } finally {
      setApproving(false);
    }
  };

  return (
    <>
      <Notice
        variant="warning"
        title={t('events.statusPending')}
        className={className}
        data-testid="event-review"
        action={
          <>
            <Button size="sm" loading={approving} disabled={approving} onClick={approve}>
              <Check />
              {t('events.approve')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setRejecting(true)}>
              <X />
              {t('events.reject')}
            </Button>
          </>
        }
      >
        {t('events.reviewText')}
      </Notice>
      <ReasonDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title={t('events.rejectTitle')}
        description={t('events.rejectText')}
        confirmLabel={t('events.rejectTitle')}
        successMessage={t('events.rejected')}
        onConfirm={async (reason) => {
          await rejectEvent({ eventId, reason });
        }}
      />
    </>
  );
}
