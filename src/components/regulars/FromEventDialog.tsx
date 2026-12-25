import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation, useOptionalQuery, useQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { formatDateDEShort } from '../../lib/utils';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Label } from '../ui/label';
import { NativeSelect } from '../ui/native-select';
import { Skeleton } from '../ui/skeleton';
import { addedText } from './addedText';
import { SellerPicker } from './SellerPicker';
import { canCome } from './sourceSellers';

/**
 * The sellers of an earlier bazaar go on the list, all or some of them, with their fee group
 * and, where labels show it, their number.
 */
export function FromEventDialog({
  eventId,
  events,
  numbered,
  places,
  open,
  onOpenChange,
}: {
  eventId: Id<'events'>;
  /** The other bazaars of the organizer, newest first */
  events: { _id: Id<'events'>; title: string; startDate: number }[];
  /** The labels show the seller number: only then it comes along */
  numbered: boolean;
  /** Places neither taken nor meant for somebody invited; undefined without a limit */
  places?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation(['organizer', 'common']);
  const addFromEvent = useMutation(api.invitationLists.addFromEvent);
  const [fromId, setFromId] = useState<Id<'events'>>();
  // Untouched: everyone who can come
  const [picked, setPicked] = useState<Set<Id<'users'>>>();
  const [saving, setSaving] = useState(false);
  const from = fromId ?? events[0]?._id;
  const source = useQuery(api.invitationLists.getSource, open && from ? { eventId: from } : 'skip');
  const people = useOptionalQuery(
    api.invitationLists.previewSource,
    open && from && source ? { fromEventId: from, eventId } : 'skip'
  );
  const possible = people?.filter(canCome) ?? [];
  const chosen = picked ? possible.filter((person) => picked.has(person.userId)) : possible;
  const count = chosen.length;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!from || count === 0) return;
    setSaving(true);
    try {
      const added = await addFromEvent({
        eventId,
        fromEventId: from,
        sellerIds: chosen.map((person) => person.userId),
      });
      const { title, description } = addedText(t, added);
      toast.success(title, { description });
      setPicked(undefined);
      onOpenChange(false);
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('regulars.fromEvent.title')}</DialogTitle>
          <DialogDescription>
            {t(numbered ? 'regulars.fromEvent.textNumbered' : 'regulars.fromEvent.text')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="regulars-from">{t('regulars.fromEvent.event')}</Label>
            <NativeSelect
              id="regulars-from"
              value={from}
              onChange={(event) => {
                setFromId(event.target.value as Id<'events'>);
                setPicked(undefined);
              }}
            >
              {events.map((event) => (
                <option key={event._id} value={event._id}>
                  {event.title} · {formatDateDEShort(event.startDate)}
                </option>
              ))}
            </NativeSelect>
          </div>
          {source === null ? (
            <p className="text-sm text-muted-foreground">{t('regulars.fromEvent.notYours')}</p>
          ) : !people ? (
            <Skeleton className="h-64 w-full rounded-lg" />
          ) : people.length > 0 ? (
            <SellerPicker
              people={people}
              value={new Set(chosen.map((person) => person.userId))}
              onChange={setPicked}
              numbered={numbered}
              places={places}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{t('regulars.fromEvent.nobody')}</p>
          )}
          {!!source?.withoutEmail && (
            <p className="text-xs text-muted-foreground">
              {t('regulars.fromEvent.withoutEmail', { count: source.withoutEmail })}
            </p>
          )}
          <DialogFooter className="items-center gap-3 sm:justify-between">
            <p className="text-xs text-muted-foreground">{t('regulars.nothingSent')}</p>
            <Button
              type="submit"
              className="max-sm:w-full"
              loading={saving}
              disabled={saving || count === 0}
            >
              {t('regulars.fromEvent.submit', { count })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
