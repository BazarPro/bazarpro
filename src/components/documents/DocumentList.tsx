import { Download, ExternalLink, FileText, Image as ImageIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DocumentView } from '../../lib/api/types';
import { formatFileSize, isPdf, type DraftDocument } from '../../lib/documents';
import { cn } from '../../lib/utils';
import { openLocalFile, useDocumentLink } from './openDocument';

export function DocumentIcon({
  contentType,
  className,
}: {
  contentType: string;
  className?: string;
}) {
  const Icon = isPdf(contentType) ? FileText : ImageIcon;
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary',
        className
      )}
    >
      <Icon className="size-5" />
    </span>
  );
}

/** "PDF · 1,2 MB" */
export function DocumentFacts({ contentType, size }: { contentType: string; size: number }) {
  const { t } = useTranslation();
  return (
    <>
      {isPdf(contentType) ? t('documents.pdf') : t('documents.image')} · {formatFileSize(size)}
    </>
  );
}

const ROW =
  'flex min-h-14 w-full items-center gap-3 rounded-lg border bg-card px-3 py-2 text-left transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function RowContent({ title, contentType, size }: Omit<DocumentView, '_id'>) {
  const { t } = useTranslation();
  const Action = isPdf(contentType) ? Download : ExternalLink;
  return (
    <>
      <DocumentIcon contentType={contentType} />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">
          <DocumentFacts contentType={contentType} size={size} />
        </span>
      </span>
      <span className="sr-only">
        {isPdf(contentType) ? t('documents.download') : t('documents.open')}
      </span>
      <Action aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </>
  );
}

/** Files to open, with type and size; also those of a message that is not sent yet. */
export function DocumentList({
  documents,
  className,
}: {
  documents: (DocumentView | DraftDocument)[];
  className?: string;
}) {
  const documentLink = useDocumentLink();
  return (
    <ul className={cn('space-y-2', className)}>
      {documents.map((document) => (
        <li key={'_id' in document ? document._id : document.key}>
          {'_id' in document ? (
            <a {...documentLink(document)} className={ROW}>
              <RowContent {...document} />
            </a>
          ) : (
            <button type="button" className={ROW} onClick={() => void openLocalFile(document)}>
              <RowContent
                title={document.title}
                contentType={document.contentType}
                size={document.size}
              />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
