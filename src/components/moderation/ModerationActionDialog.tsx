import { useState } from 'react';
import { useMutation, useQuery } from '../../lib/api/react';
import { api } from '../../lib/api/functions';
import type { Id } from '../../lib/api/types';
import { Label } from '../ui/label';
import { Textarea } from '../ui/text-area';
import { BanContentChoice } from './BanContentChoice';
import { ReasonDialog } from './ReasonDialog';
import { useTranslation } from 'react-i18next';

export type ModerationRequest =
  | { kind: 'hideProduct'; id: Id<'products'>; label: string; reportId?: Id<'reports'> }
  | { kind: 'hideEvent'; id: Id<'events'>; label: string; reportId?: Id<'reports'> }
  | { kind: 'deleteQuestion'; id: Id<'productQuestions'>; label: string; reportId?: Id<'reports'> }
  | { kind: 'banUser'; id: Id<'users'>; label: string; reportId?: Id<'reports'> }
  | { kind: 'resolveReport'; id: Id<'reports'>; label: string }
  | { kind: 'dismissReport'; id: Id<'reports'>; label: string };

/** Asks for the reason of a moderation decision and carries it out. */
export function ModerationActionDialog({
  request,
  onClose,
}: {
  request: ModerationRequest | null;
  onClose: () => void;
}) {
  // A new decision starts with empty fields
  return request && <ActionDialog key={request.id} request={request} onClose={onClose} />;
}

function ActionDialog({ request, onClose }: { request: ModerationRequest; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const hideProduct = useMutation(api.moderation.hideProduct);
  const hideEvent = useMutation(api.moderation.hideEvent);
  const deleteQuestion = useMutation(api.moderation.deleteQuestion);
  const banUser = useMutation(api.moderation.banUser);
  const resolveReport = useMutation(api.moderation.resolveReport);
  const account = useQuery(
    api.moderation.getUserSummary,
    request.kind === 'banUser' ? { userId: request.id } : 'skip'
  );
  const [hideContent, setHideContent] = useState(true);
  const [message, setMessage] = useState('');

  const key = `moderate.${request.kind}` as const;
  // Closing a report without touching the content: nobody but the reporter hears of it
  const onlyReport = request.kind === 'dismissReport' || request.kind === 'resolveReport';
  const closesReports =
    onlyReport ||
    !!request.reportId ||
    (request.kind === 'banUser' && hideContent && !!account?.openContentReportCount);

  const run = async (reason: string) => {
    const reporterMessage = (closesReports && message.trim()) || undefined;
    switch (request.kind) {
      case 'hideProduct':
        await hideProduct({
          productId: request.id,
          reason,
          reporterMessage,
          reportId: request.reportId,
        });
        break;
      case 'hideEvent':
        await hideEvent({
          eventId: request.id,
          reason,
          reporterMessage,
          reportId: request.reportId,
        });
        break;
      case 'deleteQuestion':
        await deleteQuestion({
          questionId: request.id,
          reason,
          reporterMessage,
          reportId: request.reportId,
        });
        break;
      case 'banUser':
        await banUser({
          userId: request.id,
          reason,
          reporterMessage,
          hideContent,
          reportId: request.reportId,
        });
        break;
      case 'resolveReport':
      case 'dismissReport':
        await resolveReport({
          reportId: request.id,
          status: request.kind === 'dismissReport' ? 'dismissed' : 'resolved',
          note: reason,
          reporterMessage,
        });
        break;
    }
  };

  return (
    <ReasonDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('moderate.titleWithLabel', { title: t(`${key}.title`), label: request.label })}
      description={t(`${key}.description`)}
      confirmLabel={t(`${key}.confirm`)}
      destructive={!onlyReport}
      successMessage={t(`${key}.success`)}
      reasonHint={onlyReport ? t('moderate.reasonInternal') : undefined}
      onConfirm={run}
    >
      {account && (
        <BanContentChoice account={account} checked={hideContent} onChange={setHideContent} />
      )}
      {closesReports && (
        <div className="space-y-2">
          <Label htmlFor="moderation-message">{t('moderate.reporterMessage')}</Label>
          <Textarea
            id="moderation-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={2}
            maxLength={1000}
            aria-describedby="moderation-message-hint"
          />
          <p id="moderation-message-hint" className="text-xs text-muted-foreground">
            {t('moderate.reporterMessageHint')}
          </p>
        </div>
      )}
    </ReasonDialog>
  );
}
