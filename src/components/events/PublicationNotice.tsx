import { useState } from 'react';
import { CalendarClock, Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useNowPassing } from '../../hooks/useNowPassing';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Doc } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { eventApproval } from '../../lib/eventApproval';
import { publication, suggestPublication } from '../../lib/publication';
import { formatDateTimeDE } from '../../lib/utils';
import { ScheduleDialog } from '../regulars/ScheduleDialog';
import { Notice } from '../ui/notice';
import { Button } from '../ui/button';

/**
 * That the bazaar is not published yet, and when it will be; the organizer changes it here.
 * Also that it waits for its approval, in the same place. Nothing once others can see it.
 */
export function PublicationNotice({
  event,
  canLead,
  reviews = false,
  className,
}: {
  event: Doc<'events'>;
  canLead: boolean;
  /** They approve it themselves, in the notice for administrators */
  reviews?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const setPublication = useMutation(api.events.setPublication);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const now = useNowPassing([event.publishAt, event.startDate]);
  const state = publication(event, now);
  const approval = eventApproval(event);
  const pending = approval === 'pending';
  if (event.moderation || (state === 'published' && (!pending || reviews))) return null;
  // A time has to lie before the start; publishing is possible until the end
  const canChange = canLead && now < (state === 'published' ? event.startDate : event.endDate);

  const attempt = async (heldBack: boolean, publishAt: number | null, done: string) => {
    setSaving(true);
    try {
      await setPublication({ eventId: event._id, heldBack, publishAt });
      toast.success(done);
      return true;
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const title =
    state === 'planned'
      ? t('publication.planned', { time: formatDateTimeDE(event.publishAt!) })
      : t(state === 'held' ? 'publication.held' : 'dashboard.reviewTitle');
  const text = [
    state !== 'published' && t('publication.teamOnly'),
    state !== 'published' && pending && !reviews && t('publication.pending'),
    state === 'published' && t('dashboard.reviewText'),
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <Notice
        icon={state === 'published' ? Eye : CalendarClock}
        title={title}
        className={className}
        data-testid="publication-notice"
        action={
          canChange && (
            <>
              {state === 'planned' && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => void attempt(true, null, t('publication.cancelled'))}
                >
                  {t('publication.cancel')}
                </Button>
              )}
              <Button
                size="sm"
                variant={state === 'held' ? 'default' : 'outline'}
                onClick={() => setOpen(true)}
              >
                {t(
                  state === 'held'
                    ? 'publication.publish'
                    : state === 'planned'
                      ? 'publication.change'
                      : 'publication.schedule'
                )}
              </Button>
            </>
          )
        }
      >
        {text}
      </Notice>
      <ScheduleDialog
        open={open}
        onOpenChange={setOpen}
        title={t('publication.dialogTitle')}
        text={t('publication.dialogText')}
        now={{
          title: t('publication.now'),
          hint: t(pending ? 'publication.nowApproval' : 'publication.nowHint'),
          submit: t('publication.publish'),
        }}
        later={{
          title: t('publication.later'),
          hint: t('publication.laterHint'),
          submit: t('publication.laterSubmit'),
        }}
        value={state === 'planned' ? event.publishAt : undefined}
        suggestion={suggestPublication(now, event.startDate)}
        max={event.startDate}
        onSave={(time) =>
          attempt(
            time !== null,
            time,
            time !== null
              ? t('publication.planned', { time: formatDateTimeDE(time) })
              : t(pending ? 'publication.doneApproval' : 'publication.done')
          )
        }
      />
    </>
  );
}
