import { Plus, Trash2 } from 'lucide-react';
import { get, useFieldArray, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../../components/ui/button';
import { FieldError } from '../../../../components/ui/field-error';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import { NativeSelect } from '../../../../components/ui/native-select';
import { splitLocal } from '../../../../lib/eventDates';
import {
  DATE_KINDS,
  MAX_EXTRA_DATES,
  MAX_EXTRA_DATE_TEXT,
  type DateKind,
} from '../../../../shared/eventFeatures';
import { slotLabel } from '../../../../shared/timeSlots';
import { TimeRangeFields } from './TimeRangeFields';

const NAME = 'features.extraDates';

/** More dates of the bazaar (#422) after the first drop-off and the first pickup. */
export function EditEventExtraDates() {
  const { t } = useTranslation('organizer');
  const {
    control,
    register,
    watch,
    formState: { errors },
  } = useFormContext();
  const { fields, append, remove } = useFieldArray({ control, name: NAME });
  const day = splitLocal(watch('startDate') as string | undefined).date;
  const directSale = !!watch('features.directSale');
  const kindName = (kind: DateKind) =>
    t(`slots.purpose.${slotLabel(kind, directSale)}`, { ns: 'events' });

  return (
    <>
      {fields.length > 0 && (
        <ul className="space-y-3">
          {fields.map((field, index) => {
            const path = `${NAME}.${index}`;
            const id = `extraDate${index}`;
            const label = ((watch(`${path}.label`) as string | undefined) ?? '').trim();
            const kind = (watch(`${path}.kind`) as DateKind | '' | undefined) || undefined;
            const message = (key: string) =>
              (get(errors, `${path}.${key}`) as { message?: string } | undefined)?.message;
            const labelError = message('label');
            const timeError = message('end');
            return (
              <li key={field.id} className="space-y-4 rounded-lg border p-4">
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1 space-y-2">
                    <Label htmlFor={`${id}Kind`}>{t('extraDates.kind')}</Label>
                    <NativeSelect id={`${id}Kind`} {...register(`${path}.kind`)}>
                      {DATE_KINDS.map((option) => (
                        <option key={option} value={option}>
                          {kindName(option)}
                        </option>
                      ))}
                      <option value="">{t('extraDates.other')}</option>
                    </NativeSelect>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive"
                    aria-label={t('extraDates.remove', {
                      label:
                        label ||
                        (kind ? kindName(kind) : t('extraDates.unnamed', { number: index + 1 })),
                    })}
                    onClick={() => remove(index)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${id}Label`}>
                    {t(kind ? 'extraDates.labelOptional' : 'extraDates.label')}
                  </Label>
                  <Input
                    id={`${id}Label`}
                    maxLength={MAX_EXTRA_DATE_TEXT}
                    placeholder={t(
                      kind ? 'extraDates.kindPlaceholder' : 'extraDates.labelPlaceholder'
                    )}
                    aria-invalid={!!labelError}
                    aria-describedby={labelError ? `${id}LabelError` : undefined}
                    {...register(`${path}.label`)}
                  />
                </div>
                <FieldError id={`${id}LabelError`}>{labelError}</FieldError>
                <TimeRangeFields
                  id={id}
                  label={t('extraDates.when')}
                  startName={`${path}.start`}
                  endName={`${path}.end`}
                  defaultDay={day}
                />
                <FieldError>{timeError}</FieldError>
                <div className="space-y-2">
                  <Label htmlFor={`${id}Place`}>{t('extraDates.place')}</Label>
                  <Input
                    id={`${id}Place`}
                    maxLength={MAX_EXTRA_DATE_TEXT}
                    placeholder={t('extraDates.placePlaceholder')}
                    {...register(`${path}.place`)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {fields.length < MAX_EXTRA_DATES && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            append(
              { kind: '', label: '', start: '', end: '', place: '' },
              { focusName: `${NAME}.${fields.length}.kind` }
            )
          }
        >
          <Plus />
          {t('extraDates.add')}
        </Button>
      )}
    </>
  );
}
