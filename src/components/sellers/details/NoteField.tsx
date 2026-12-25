import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { api } from '../../../lib/api/functions';
import { useMutation } from '../../../lib/api/react';
import type { Id, SellerNote, SellerNoteAudience } from '../../../lib/api/types';
import { getUserFacingErrorMessage } from '../../../lib/errors';
import { formatDateTimeDE } from '../../../lib/utils';
import { Button } from '../../ui/button';
import { Notice } from '../../ui/notice';
import { Textarea } from '../../ui/text-area';

/** backend/src/modules/seller_notes.rs */
const MAX_LENGTH = 500;

/** A text being written, and the version of the note it started from (null: there was none) */
export type NoteDraft = { text: string; version: string | null };

/**
 * One of the two notes on a seller (#435): who reads it stands next to its name, always.
 * Someone else may write at the same time: then both texts show and the writer decides,
 * nothing is overwritten unseen.
 */
export function NoteField({
  eventId,
  sellerId,
  audience,
  title,
  readers,
  hint,
  placeholder,
  note,
  draft,
  onDraft,
  readOnly = false,
}: {
  eventId: Id<'events'>;
  sellerId: Id<'users'>;
  audience: SellerNoteAudience;
  title: string;
  /** Who can read it */
  readers: ReactNode;
  /** More about it, below the field while writing */
  hint?: string;
  placeholder: string;
  note?: SellerNote;
  /** Kept outside: a text survives closing the details by the back button */
  draft?: NoteDraft;
  onDraft: (draft: NoteDraft | undefined) => void;
  readOnly?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const save = useMutation(api.sellerNotes.save);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const writing = !!draft;
  // The last field of the sheet: its buttons must not stay below the edge
  useEffect(() => {
    if (writing) form.current?.scrollIntoView?.({ block: 'nearest' });
  }, [writing]);
  const suffix = audience === 'team' ? 'Team' : 'Seller';
  const version = note?.version ?? null;
  const changed = !busy && !!draft && draft.version !== version && draft.text.trim() !== note?.text;

  const store = async (text: string, from: string | null) => {
    setBusy(true);
    try {
      await save({ eventId, sellerId, audience, text, version: from });
      onDraft(undefined);
      toast.success(t(text.trim() ? 'sellerNote.saved' : 'sellerNote.deleted'));
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <div className="min-w-0 text-sm">
          <label htmlFor={draft && id} className="font-medium">
            {title}
          </label>
          <div className="flex items-center gap-1 text-xs text-muted-foreground">{readers}</div>
        </div>
        {!draft && !readOnly && (
          <div className="flex shrink-0 gap-1">
            {note && (
              <Button
                variant="ghost"
                size="icon"
                className="size-9 text-muted-foreground hover:text-destructive"
                aria-label={t(`sellerNote.delete${suffix}`)}
                title={t(`sellerNote.delete${suffix}`)}
                disabled={busy}
                onClick={() => void store('', version)}
              >
                <Trash2 className="size-4" />
              </Button>
            )}
            <Button
              variant="ghost"
              size={note ? 'icon' : 'sm'}
              className={note ? 'size-9' : 'h-9'}
              aria-label={t(`sellerNote.${note ? 'edit' : 'add'}${suffix}`)}
              title={note && t(`sellerNote.edit${suffix}`)}
              disabled={busy}
              onClick={() => onDraft({ text: note?.text ?? '', version })}
            >
              {note ? (
                <Pencil className="size-4" />
              ) : (
                <>
                  <Plus className="size-4" /> {t('sellerNote.add')}
                </>
              )}
            </Button>
          </div>
        )}
      </div>

      {!draft && note && (
        <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
          <p className="whitespace-pre-line [overflow-wrap:anywhere]">{note.text}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t(note.updatedBy ? 'sellerNote.by' : 'sellerNote.at', {
              name: note.updatedBy,
              time: formatDateTimeDE(note.updatedAt),
            })}
          </p>
        </div>
      )}

      {draft && (
        <form
          ref={form}
          className="scroll-mb-4 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void store(draft.text, draft.version);
          }}
        >
          <Textarea
            id={id}
            autoFocus
            rows={3}
            maxLength={MAX_LENGTH}
            placeholder={placeholder}
            value={draft.text}
            aria-describedby={hint && `${id}-hint`}
            onChange={(event) => onDraft({ ...draft, text: event.target.value })}
          />
          {hint && (
            <p id={`${id}-hint`} className="text-xs text-muted-foreground">
              {hint}
            </p>
          )}
          {changed ? (
            <Notice variant="warning" role="alert" title={t('sellerNote.changedTitle')}>
              <p className="whitespace-pre-line [overflow-wrap:anywhere]">
                {note
                  ? t('sellerNote.changedText', { text: note.text })
                  : t('sellerNote.changedGone')}
              </p>
              <div className="mt-2 flex flex-wrap gap-2 text-foreground">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onDraft({ ...draft, version })}
                >
                  {t('sellerNote.keepMine')}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => onDraft(undefined)}>
                  {t('sellerNote.takeTheirs')}
                </Button>
              </div>
            </Notice>
          ) : (
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => onDraft(undefined)}
              >
                {t('sellerNote.cancel')}
              </Button>
              <Button
                type="submit"
                size="sm"
                loading={busy}
                disabled={busy || draft.text.trim() === (note?.text ?? '')}
              >
                {t('sellerNote.save')}
              </Button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
