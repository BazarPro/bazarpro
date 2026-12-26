import { useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SellerPicker } from '../../../../../components/regulars/SellerPicker';
import { canCome } from '../../../../../components/regulars/sourceSellers';
import { Button } from '../../../../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../components/ui/dialog';
import { FieldError } from '../../../../../components/ui/field-error';
import { LabelWithInfo } from '../../../../../components/ui/info-tip';
import { Input } from '../../../../../components/ui/input';
import { api } from '../../../../../lib/api/functions';
import { useOptionalQuery } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import { localTime } from '../../../../../lib/eventDates';
import type { TakeOver } from '../../../../../lib/eventDraft';

interface Values {
  vendorLimit?: number;
  endDate?: string;
  features?: { labelMark?: string };
}

/**
 * Below the switch for the sellers of the copied bazaar (#418): which of them come along,
 * and until when their old numbers wait for them. The latter only with labels that show it.
 */
export function TakeOverSellers({
  value,
  onChange,
}: {
  value: TakeOver;
  onChange: (value: TakeOver) => void;
}) {
  const { t } = useTranslation(['organizer', 'common']);
  const values = useFormContext().watch() as Values;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Set<Id<'users'>>>(new Set());
  const people = useOptionalQuery(api.invitationLists.previewSource, {
    fromEventId: value.eventId as Id<'events'>,
  });
  if (!people?.length) return null;
  const numbered = values.features?.labelMark === 'sellerNumber';
  const possible = people.filter(canCome);
  const kept = value.sellerIds && new Set(value.sellerIds);
  const chosen = kept ? possible.filter((person) => kept.has(person.userId)) : possible;
  const limit = values.vendorLimit;
  const places = limit && limit > 0 ? limit : undefined;
  const until = value.numbersUntil ? localTime(value.numbersUntil) : undefined;
  const wrong =
    until !== undefined && (!(until > Date.now()) || until >= localTime(values.endDate));

  return (
    <div className="mt-3 space-y-4 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-sm">
          <span className="block font-medium">
            {t('wizard.takeOver.chosen', { count: chosen.length, total: possible.length })}
          </span>
          {places !== undefined && chosen.length > places && (
            <span className="block text-warning-soft-foreground">
              {t('wizard.takeOver.places', { count: places })}
            </span>
          )}
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            setDraft(new Set(chosen.map((person) => person.userId)));
            setOpen(true);
          }}
        >
          {t('wizard.takeOver.choose')}
        </Button>
      </div>
      {numbered && (
        <div className="space-y-1.5 sm:max-w-xs">
          <LabelWithInfo htmlFor="numbers-until" info={t('wizard.takeOver.numbersInfo')}>
            {t('wizard.takeOver.numbersUntil')}
          </LabelWithInfo>
          <Input
            id="numbers-until"
            type="datetime-local"
            value={value.numbersUntil ?? ''}
            aria-invalid={wrong}
            onChange={(event) => onChange({ ...value, numbersUntil: event.target.value })}
          />
          {wrong ? (
            <FieldError>{t('wizard.takeOver.numbersWrong')}</FieldError>
          ) : (
            !value.numbersUntil && (
              <p className="text-xs text-muted-foreground">{t('wizard.takeOver.numbersAlways')}</p>
            )
          )}
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('wizard.takeOver.chooseTitle')}</DialogTitle>
            <DialogDescription>{t('regulars.nothingSent')}</DialogDescription>
          </DialogHeader>
          <SellerPicker
            people={people}
            value={draft}
            onChange={setDraft}
            numbered={numbered}
            places={places}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t('common:actions.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => {
                const everyone = possible.every((person) => draft.has(person.userId));
                onChange({
                  ...value,
                  // Nobody chosen is the switch turned off
                  sellers: draft.size > 0,
                  sellerIds: everyone || draft.size === 0 ? undefined : [...draft],
                });
                setOpen(false);
              }}
            >
              {t('wizard.takeOver.apply')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
