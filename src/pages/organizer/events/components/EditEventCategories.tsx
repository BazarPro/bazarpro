import { FormSection } from '../../../../components/ui/form-section';
import { FieldError } from '../../../../components/ui/field-error';
import { useFormContext } from 'react-hook-form';
import { Label } from '../../../../components/ui/label';
import type { Doc } from '../../../../lib/api/types';
import { useEffect } from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useServiceLabel, useServices } from '../../../../i18n/services';
import { CategoryTreePicker } from './CategoryTreePicker';
import { cn } from '../../../../lib/utils';

type EventCategoriesProbs = {
  categoryList: Doc<'categories'>[];
  /** Without a card of its own, e.g. inside a folded group */
  bare?: boolean;
};

/** The categories a bazaar allows. */
function AllowedCategories({ categoryList }: EventCategoriesProbs) {
  const { t } = useTranslation('organizer');
  const { watch, setValue } = useFormContext();
  return (
    <CategoryTreePicker
      idPrefix="allowed"
      label={t('categories.allowed')}
      info={t('categories.allowedHint')}
      categoryList={categoryList}
      value={(watch('categories') as string[] | undefined) ?? []}
      onChange={(next) =>
        setValue('categories', next, {
          shouldValidate: true,
          shouldDirty: true,
          shouldTouch: true,
        })
      }
    />
  );
}

export function EditEventCategories({ categoryList, bare = false }: EventCategoriesProbs) {
  const { t } = useTranslation('organizer');
  const {
    watch,
    setValue,
    register,
    formState: { errors },
  } = useFormContext();

  const services: string[] = watch('services') || [];
  const available = useServices();
  const serviceLabel = useServiceLabel();

  useEffect(() => {
    register('categories');
    register('services');
  }, [register]);

  const toggleService = (svc: string) => {
    const current = services.includes(svc)
      ? services.filter((s: string) => s !== svc)
      : [...services, svc];
    setValue('services', current, { shouldValidate: true, shouldDirty: true, shouldTouch: true });
  };

  return (
    <FormSection className={bare ? 'border-0 pt-0 shadow-none sm:pt-0' : undefined}>
      <AllowedCategories categoryList={categoryList} />
      {errors.categories && <FieldError>{errors.categories.message as string}</FieldError>}

      <div className="space-y-2">
        <Label>{t('categories.services')}</Label>
        <div className="flex flex-wrap gap-2 mb-2">
          {/* Chips to switch on and off: buttons, so they work with the keyboard too */}
          {(available ?? []).map(({ name: svc }) => {
            const on = services.includes(svc);
            return (
              <button
                key={svc}
                type="button"
                aria-pressed={on}
                onClick={() => toggleService(svc)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  on
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-input bg-card text-foreground hover:bg-accent dark:bg-transparent'
                )}
              >
                {on && <Check className="size-3.5" aria-hidden />}
                {serviceLabel(svc)}
              </button>
            );
          })}
        </div>
      </div>
    </FormSection>
  );
}
