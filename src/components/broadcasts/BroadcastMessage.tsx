import { AlertTriangle } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { BroadcastView } from '../../lib/api/types';
import type { DraftDocument } from '../../lib/documents';
import { DocumentList } from '../documents/DocumentList';

/** One message of the organizer as its readers see it, with its files. */
export function BroadcastMessage({
  subject,
  body,
  important,
  attachments = [],
  isNew = false,
  children,
}: Pick<BroadcastView, 'subject' | 'body' | 'important'> & {
  attachments?: BroadcastView['attachments'] | DraftDocument[];
  isNew?: boolean;
  /** Below the subject: when it was sent and to whom */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="border-l-2 border-primary/40 pl-4">
      <p className="flex flex-wrap items-center gap-2 font-medium">
        {isNew && (
          <span className="rounded bg-destructive px-1.5 py-0.5 text-xs font-semibold text-destructive-foreground">
            {t('broadcasts.new')}
          </span>
        )}
        {important && (
          <span className="inline-flex items-center gap-1 rounded bg-warning-soft px-1.5 py-0.5 text-xs font-semibold text-warning-soft-foreground">
            <AlertTriangle className="h-3 w-3" /> {t('broadcasts.important')}
          </span>
        )}
        {subject}
      </p>
      {children && <p className="text-xs text-muted-foreground">{children}</p>}
      <p className="mt-2 whitespace-pre-line break-words text-sm">{body}</p>
      {attachments.length > 0 && <DocumentList documents={attachments} className="mt-3" />}
    </div>
  );
}
