import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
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
import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
import { addedText } from './addedText';

/** The sellers of an earlier bazaar go on the list, with their fee group and, on demand, number. */
export function FromEventDialog({
  eventId,
  events,
  numbered,
  open,
  onOpenChange,
}: {
  eventId: Id<'events'>;
  /** The other bazaars of the organizer, newest first */
  events: { _id: Id<'events'>; title: string; startDate: number }[];
  /** The labels show the seller number: only then it comes along */
  numbered: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation(['organizer', 'common']);
  const addFromEvent = useMutation(api.invitationLists.addFromEvent);
  const [chosen, setChosen] = useState<Id<'events'>>();
  const [who, setWho] = useState<'sellers' | 'active'>('sellers');
  const [saving, setSaving] = useState(false);
  const from = chosen ?? events[0]?._id;
  const source = useQuery(api.invitationLists.getSource, open && from ? { eventId: from } : 'skip');
  const count = source?.[who] ?? 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!from || count === 0) return;
    setSaving(true);
    try {
      const added = await addFromEvent({
        eventId,
        fromEventId: from,
        onlyActive: who === 'active',
      });
      const { title, description } = addedText(t, added);
      toast.success(title, { description });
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
              onChange={(event) => setChosen(event.target.value as Id<'events'>)}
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
          ) : (
            <RadioGroup
              aria-label={t('regulars.fromEvent.who')}
              value={who}
              onValueChange={(next) => setWho(next as 'sellers' | 'active')}
            >
              {(['sellers', 'active'] as const).map((option) => (
                <Label
                  key={option}
                  htmlFor={`regulars-${option}`}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal"
                >
                  <RadioGroupItem id={`regulars-${option}`} value={option} className="mt-0.5" />
                  <span className="min-w-0 flex-1 font-medium">
                    {t(`regulars.fromEvent.${option}`)}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {source?.[option] ?? '…'}
                  </span>
                </Label>
              ))}
            </RadioGroup>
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
