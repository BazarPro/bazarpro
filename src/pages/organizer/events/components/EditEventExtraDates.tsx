import { CalendarDays, Plus, Trash2 } from 'lucide-react';
import { get, useFieldArray, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../../components/ui/button';
import { FieldError } from '../../../../components/ui/field-error';
import { InfoTip } from '../../../../components/ui/info-tip';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import { splitLocal } from '../../../../lib/eventDates';
import { MAX_EXTRA_DATES, MAX_EXTRA_DATE_TEXT } from '../../../../shared/eventFeatures';
import { TimeRangeFields } from './TimeRangeFields';

const NAME = 'features.extraDates';

/** Further dates of the bazaar (#422), only announced on its page. */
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

  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-1.5 font-sans text-sm font-medium">
        <CalendarDays className="h-4 w-4 text-primary" />
        {t('extraDates.title')}
        <InfoTip>{t('extraDates.info')}</InfoTip>
      </h3>
      {fields.length > 0 && (
        <ul className="space-y-3">
          {fields.map((field, index) => {
            const path = `${NAME}.${index}`;
            const id = `extraDate${index}`;
            const label = ((watch(`${path}.label`) as string | undefined) ?? '').trim();
            const message = (key: string) =>
              (get(errors, `${path}.${key}`) as { message?: string } | undefined)?.message;
            const labelError = message('label');
            const timeError = message('end');
            return (
              <li key={field.id} className="space-y-4 rounded-lg border p-4">
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1 space-y-2">
                    <Label htmlFor={`${id}Label`}>{t('extraDates.label')}</Label>
                    <Input
                      id={`${id}Label`}
                      maxLength={MAX_EXTRA_DATE_TEXT}
                      placeholder={t('extraDates.labelPlaceholder')}
                      aria-invalid={!!labelError}
                      aria-describedby={labelError ? `${id}LabelError` : undefined}
                      {...register(`${path}.label`)}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive"
                    aria-label={t('extraDates.remove', {
                      label: label || t('extraDates.unnamed', { number: index + 1 }),
                    })}
                    onClick={() => remove(index)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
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
              { label: '', start: '', end: '', place: '' },
              { focusName: `${NAME}.${fields.length}.label` }
            )
          }
        >
          <Plus />
          {t('extraDates.add')}
        </Button>
      )}
    </section>
  );
}
