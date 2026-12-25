import { dateLocale } from '../i18n/format';
import type { DocumentArgs, DocumentView } from './api/types';

/** A document of a form: saved already (`documentId`), or uploaded and not saved yet. */
export interface DraftDocument {
  /** Stays while the file is replaced */
  key: string;
  title: string;
  contentType: string;
  size: number;
  documentId?: DocumentView['_id'];
  fileId?: string;
  /** The upload as it is on this device, to look at it before it is saved */
  file?: File;
  uploading?: boolean;
}

export const isPdf = (contentType: string) => contentType === 'application/pdf';

/** "340 KB", "1,2 MB" */
export function formatFileSize(bytes: number): string {
  const inMb = bytes >= 1024 * 1024;
  return new Intl.NumberFormat(dateLocale(), {
    style: 'unit',
    unit: inMb ? 'megabyte' : 'kilobyte',
    maximumFractionDigits: inMb ? 1 : 0,
  }).format(inMb ? bytes / 1024 / 1024 : Math.max(1, Math.round(bytes / 1024)));
}

/** A first title from the name of the file: "flyer_2027.pdf" → "flyer 2027" */
export function titleFromFileName(name: string, max: number): string {
  return name
    .replace(/\.[^.]*$/, '')
    .replace(/[_\s]+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

export const draftsOf = (documents: DocumentView[] | undefined): DraftDocument[] =>
  (documents ?? []).map(({ _id, title, contentType, size }) => ({
    key: _id,
    documentId: _id,
    title,
    contentType,
    size,
  }));

/** Whether all files are uploaded and have a title, as the server wants them. */
export const documentsReady = (drafts: DraftDocument[]) =>
  drafts.every((draft) => !draft.uploading && draft.title.trim());

export const documentArgs = (drafts: DraftDocument[]): DocumentArgs[] =>
  drafts.map(({ documentId, fileId, title }) => ({
    ...(fileId ? { fileId } : { documentId }),
    title: title.trim(),
  }));

/** Whether the form differs from what is saved: only then the documents are sent along. */
export function documentsChanged(drafts: DraftDocument[], saved: DocumentView[] | undefined) {
  const before = saved ?? [];
  return (
    drafts.length !== before.length ||
    drafts.some(
      (draft, index) =>
        !!draft.fileId ||
        draft.documentId !== before[index]._id ||
        draft.title.trim() !== before[index].title
    )
  );
}
