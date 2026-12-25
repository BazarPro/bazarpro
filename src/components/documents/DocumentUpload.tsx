import { ArrowDown, ArrowUp, Eye, LoaderCircle, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useApiClient, useMutation } from '../../lib/api/react';
import { titleFromFileName, type DraftDocument } from '../../lib/documents';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { normalizeImageForUpload } from '../../lib/imageProcessing';
import { cn } from '../../lib/utils';
import { MAX_DOCUMENT_BYTES, MAX_DOCUMENT_TITLE } from '../../shared/documents';
import { Button } from '../ui/button';
import { FieldError } from '../ui/field-error';
import { Input } from '../ui/input';
import { Notice } from '../ui/notice';
import { DocumentFacts, DocumentIcon } from './DocumentList';
import { openLocalFile, useDocumentLink } from './openDocument';

/** Some phones name no type; what counts is what the server finds in the file */
const looksLikePdf = (file: File) =>
  file.type === 'application/pdf' || (!file.type.startsWith('image/') && /\.pdf$/i.test(file.name));
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp';
const MAX_MB = MAX_DOCUMENT_BYTES / 1024 / 1024;
/** Larger than photos of items: the small print of a flyer or site plan stays readable */
const IMAGE_SIZE = { maxWidth: 2400, maxHeight: 2400 };

/**
 * Files of a form: each is uploaded and checked at once, so an error shows before saving or
 * sending. `onChange` gets a function, because uploads end while others are being edited.
 */
export function DocumentUpload({
  value,
  onChange,
  max,
  sortable = false,
}: {
  value: DraftDocument[];
  onChange: (update: (documents: DraftDocument[]) => DraftDocument[]) => void;
  max: number;
  /** The order matters, e.g. on the page of the bazaar */
  sortable?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const client = useApiClient();
  const documentLink = useDocumentLink();
  const discardUploads = useMutation(api.documents.discardUploads);
  const [errors, setErrors] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const id = useId();
  const replaceInput = useRef<HTMLInputElement>(null);
  const replacing = useRef<string>(undefined);
  const latest = useRef(value);
  latest.current = value;
  const removed = useRef(new Set<string>());
  // Moving or removing a row takes the focus away with it
  const focusNext = useRef<string>(undefined);
  useEffect(() => {
    if (!focusNext.current) return;
    const button = document.getElementById(focusNext.current);
    focusNext.current = undefined;
    button?.focus();
  });

  /** Left over: gone at once, else with the server's hourly cleanup */
  const discard = (fileId: string | undefined) => {
    if (fileId) void discardUploads({ fileIds: [fileId] }).catch(() => {});
  };

  const uploadFile = async (file: File) => {
    const pdf = looksLikePdf(file);
    if (!pdf && !IMAGE_TYPES.includes(file.type)) throw new Error(t('documentUpload.wrongType'));
    // Scaled down and without the metadata of the camera, like every picture
    const ready = pdf
      ? file
      : await normalizeImageForUpload(file, {
          ...IMAGE_SIZE,
          // Safari writes no WebP but PNG instead, far too large for a photo
          ...(file.type === 'image/jpeg' && { mimeType: 'image/jpeg' }),
        }).catch(() => {
          throw new Error(t('documentUpload.unreadable'));
        });
    if (ready.size > MAX_DOCUMENT_BYTES)
      throw new Error(t('documentUpload.tooLarge', { max: MAX_MB }));
    return { ...(await client.uploadDocument(ready)), file: ready };
  };

  const add = async (files: File[]) => {
    const room = Math.max(0, max - latest.current.length);
    const chosen = files.slice(0, room).map((file) => ({
      file,
      draft: {
        key: crypto.randomUUID(),
        title: titleFromFileName(file.name, MAX_DOCUMENT_TITLE) || t('documentUpload.untitled'),
        contentType: looksLikePdf(file) ? 'application/pdf' : file.type,
        size: file.size,
        uploading: true,
      } satisfies DraftDocument,
    }));
    setErrors(files.length > room ? [t('documentUpload.tooMany', { max })] : []);
    onChange((documents) => [...documents, ...chosen.map(({ draft }) => draft)]);
    for (const { file, draft } of chosen) await finish(draft.key, file, true);
  };

  /** Uploads the file into its row; when that fails a new row goes, a replaced one stays. */
  const finish = async (key: string, file: File, isNew: boolean) => {
    const previous = latest.current.find((document) => document.key === key)?.fileId;
    try {
      const uploaded = await uploadFile(file);
      // Taken out while it was on its way
      if (removed.current.has(key)) return discard(uploaded.fileId);
      onChange((documents) =>
        documents.map((document) =>
          document.key === key ? { ...document, ...uploaded, uploading: false } : document
        )
      );
      if (!isNew) discard(previous);
      setAnnouncement(t('documentUpload.uploaded', { name: file.name }));
    } catch (error) {
      setErrors((all) => [...all, `„${file.name}“: ${getUserFacingErrorMessage(error)}`]);
      onChange((documents) =>
        isNew
          ? documents.filter((document) => document.key !== key)
          : documents.map((document) =>
              document.key === key ? { ...document, uploading: false } : document
            )
      );
    }
  };

  const replace = (file: File | undefined) => {
    const key = replacing.current;
    if (!file || !key) return;
    setErrors([]);
    onChange((documents) =>
      documents.map((document) =>
        document.key === key ? { ...document, uploading: true } : document
      )
    );
    void finish(key, file, false);
  };

  const remove = (document: DraftDocument) => {
    removed.current.add(document.key);
    onChange((documents) => documents.filter(({ key }) => key !== document.key));
    discard(document.fileId);
    setAnnouncement(t('documentUpload.removed', { title: document.title }));
    focusNext.current = `${id}-add`;
  };

  const move = (index: number, by: 1 | -1) => {
    const target = index + by;
    const { key, title } = value[index];
    onChange((documents) => {
      const next = [...documents];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setAnnouncement(
      t('documentUpload.moved', { title, position: target + 1, count: value.length })
    );
    // At the end of the list the button of this direction is off
    const direction = target === 0 ? 'down' : target === value.length - 1 ? 'up' : undefined;
    focusNext.current = `${id}-${key}-${direction ?? (by === 1 ? 'down' : 'up')}`;
  };

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    // Types are checked one by one, so each refused file says why
    onDrop: (files) => void add(files),
    noClick: true,
    noKeyboard: true,
  });
  const full = value.length >= max;

  return (
    <div className="space-y-3">
      {value.length > 0 && (
        <ul className="space-y-2">
          {value.map((document, index) => {
            const { key, title, contentType, size, uploading } = document;
            const missingTitle = !title.trim();
            return (
              <li key={key} className="rounded-lg border p-3">
                <div className="flex items-center gap-3">
                  <DocumentIcon contentType={contentType} />
                  <div className="min-w-0 flex-1">
                    <label htmlFor={`${id}-${key}`} className="sr-only">
                      {t('documentUpload.title', { number: index + 1 })}
                    </label>
                    <Input
                      id={`${id}-${key}`}
                      value={title}
                      maxLength={MAX_DOCUMENT_TITLE}
                      placeholder={t('documentUpload.titlePlaceholder')}
                      aria-invalid={missingTitle}
                      aria-describedby={missingTitle ? `${id}-${key}-error` : undefined}
                      onChange={(event) => {
                        const next = event.target.value;
                        onChange((documents) =>
                          documents.map((other) =>
                            other.key === key ? { ...other, title: next } : other
                          )
                        );
                      }}
                      // Enter would send the form around it
                      onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
                    />
                  </div>
                </div>
                {missingTitle && (
                  <FieldError id={`${id}-${key}-error`}>
                    {t('documentUpload.titleMissing')}
                  </FieldError>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1">
                  <span className="mr-auto pl-1 text-xs text-muted-foreground">
                    {uploading ? (
                      <span className="inline-flex items-center gap-1.5">
                        <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
                        {t('documentUpload.uploading')}
                      </span>
                    ) : (
                      <DocumentFacts contentType={contentType} size={size} />
                    )}
                  </span>
                  <span className="flex items-center gap-1">
                    {sortable && value.length > 1 && (
                      <>
                        <Button
                          id={`${id}-${key}-up`}
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={index === 0}
                          aria-label={t('documentUpload.moveUp', { title })}
                          onClick={() => move(index, -1)}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          id={`${id}-${key}-down`}
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={index === value.length - 1}
                          aria-label={t('documentUpload.moveDown', { title })}
                          onClick={() => move(index, 1)}
                        >
                          <ArrowDown />
                        </Button>
                      </>
                    )}
                    {document.documentId && !document.fileId ? (
                      <Button asChild variant="ghost" size="icon">
                        <a
                          {...documentLink({ ...document, _id: document.documentId })}
                          aria-label={t('documentUpload.view', { title })}
                        >
                          <Eye />
                        </a>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={uploading}
                        aria-label={t('documentUpload.view', { title })}
                        onClick={() => void openLocalFile(document)}
                      >
                        <Eye />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={uploading}
                      aria-label={t('documentUpload.replace', { title })}
                      onClick={() => {
                        replacing.current = key;
                        replaceInput.current?.click();
                      }}
                    >
                      <RefreshCw />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-destructive"
                      aria-label={t('documentUpload.remove', { title })}
                      onClick={() => remove(document)}
                    >
                      <Trash2 />
                    </Button>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div
        {...getRootProps()}
        className={cn(
          'flex flex-col items-center gap-2 rounded-lg border border-dashed p-4 text-center transition-colors',
          isDragActive && 'border-primary bg-primary/10'
        )}
      >
        <input
          {...getInputProps({ accept: ACCEPT, 'aria-label': t('documentUpload.choose') })}
          disabled={full}
        />
        <Button
          id={`${id}-add`}
          type="button"
          variant="outline"
          // Stays focusable, so the focus has a place when the list is full
          aria-disabled={full}
          className={cn(full && 'opacity-50')}
          onClick={() => !full && open()}
        >
          <Upload />
          {value.length ? t('documentUpload.chooseMore') : t('documentUpload.choose')}
        </Button>
        <p className="text-balance text-xs text-muted-foreground">
          {full ? t('documentUpload.full', { max }) : t('documentUpload.hint', { max, mb: MAX_MB })}
        </p>
      </div>
      <input
        ref={replaceInput}
        type="file"
        accept={ACCEPT}
        hidden
        data-testid="replace-document"
        onChange={(event) => {
          replace(event.target.files?.[0]);
          // The same file can be chosen again
          event.target.value = '';
        }}
      />
      {errors.length > 0 && (
        <Notice variant="destructive">
          {errors.map((error, index) => (
            <p key={index}>{error}</p>
          ))}
        </Notice>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
