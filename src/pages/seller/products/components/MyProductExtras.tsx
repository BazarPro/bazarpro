import { FieldError } from '../../../../components/ui/field-error';
import { Controller, useFormContext } from 'react-hook-form';
import { useQuery } from '../../../../lib/api/react';
import { api } from '../../../../lib/api/functions';
import { fieldMaxLength, getCategoryFields } from '../../../../shared/categoryFields';
import { AmountInput } from '../../../../components/ui/amount-input';
import { Input } from '../../../../components/ui/input';
import { Textarea } from '../../../../components/ui/text-area';
import { TextLength } from '../../../../components/ui/text-length';
import { TEXT_LIMITS } from '../../../../shared/textLimits';
import { Label } from '../../../../components/ui/label';
import { Checkbox } from '../../../../components/ui/checkbox';
import { Button } from '../../../../components/ui/button';
import { useTranslation } from 'react-i18next';
import { categoryFieldText } from '../../../../i18n/categoryFields';

/**
 * Extra fields of the selected category, e.g. frame number for bikes. `requiredFields`
 * are the keys a chosen bazaar requires; they are marked with an asterisk.
 */
export function MyProductCategoryFields({
  requiredFields = [],
  fixedFields = [],
  allFixed = false,
}: {
  requiredFields?: string[];
  /** Keys a bazaar keeps on record; they cannot change any more */
  fixedFields?: string[];
  /** The item is at a bazaar: none of them can change */
  allFixed?: boolean;
}) {
  const {
    register,
    watch,
    setValue,
    formState: { errors },
  } = useFormContext();
  const categoryList = useQuery(api.categories.getAllCategories);
  const fields = getCategoryFields(watch('categoryId'), categoryList);
  const fieldErrors = errors.attributes as Record<string, { message?: string }> | undefined;

  if (fields.length === 0) return null;

  return (
    <div className="grid md:grid-cols-2 gap-4">
      {fields.map((field) => {
        const name = `attributes.${field.key}`;
        const readOnly = allFixed || (fixedFields.includes(field.key) && !!watch(name));
        const notFound = field.notFoundButton
          ? categoryFieldText(field, 'notFoundValue')
          : undefined;
        return (
          <div key={field.key} className="space-y-2">
            <Label htmlFor={`attr-${field.key}`}>
              {categoryFieldText(field, 'label')}
              {requiredFields.includes(field.key) && ' *'}
            </Label>
            <div className="flex gap-2">
              <Input
                id={`attr-${field.key}`}
                placeholder={readOnly ? undefined : categoryFieldText(field, 'placeholder')}
                maxLength={fieldMaxLength(field)}
                readOnly={readOnly}
                {...register(name)}
              />
              {notFound && !readOnly && (
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  onClick={() =>
                    setValue(name, notFound, { shouldDirty: true, shouldValidate: true })
                  }
                >
                  {categoryFieldText(field, 'notFound')}
                </Button>
              )}
            </div>
            {fieldErrors?.[field.key]?.message ? (
              <FieldError>{fieldErrors[field.key].message}</FieldError>
            ) : (
              !readOnly &&
              categoryFieldText(field, 'hint') && (
                <p className="text-xs text-muted-foreground">{categoryFieldText(field, 'hint')}</p>
              )
            )}
          </div>
        );
      })}
    </div>
  );
}

export function MyProductDescription() {
  const { t } = useTranslation('seller');
  const {
    register,
    watch,
    formState: { errors },
  } = useFormContext();
  return (
    <div className="space-y-2">
      <Label htmlFor="description">{t('form.description')}</Label>
      <Textarea
        id="description"
        aria-invalid={!!errors.description}
        aria-describedby={errors.description ? 'description-error' : undefined}
        {...register('description')}
        maxLength={TEXT_LIMITS.itemDescription}
        placeholder={t('form.descriptionPlaceholder')}
        rows={3}
      />
      <TextLength value={watch('description')} limit="itemDescription" />
      {errors.description && (
        <FieldError id="description-error">{errors.description.message as string}</FieldError>
      )}
    </div>
  );
}

/**
 * Price negotiation settings. They only take effect at bazaars whose organizer
 * switched on price offers or negotiating, so they live on the product.
 * `allowOffers` is false for walk-in sellers: without an account nobody could answer
 * online offers, only the minimum price for the cash desk applies.
 */
export function MyProductNegotiation({ allowOffers = true }: { allowOffers?: boolean }) {
  const { t } = useTranslation('seller');
  const {
    control,
    formState: { errors },
  } = useFormContext();

  return (
    <div className="rounded-lg border bg-muted/30 p-4 space-y-4">
      <div>
        <div className="font-medium">{t('form.negotiable')}</div>
        <p className="text-xs text-muted-foreground">
          {allowOffers ? t('form.negotiableOffers') : t('form.negotiableCash')}
        </p>
      </div>
      {allowOffers && (
        <div className="flex items-start gap-3">
          <Controller
            name="acceptsOffers"
            control={control}
            render={({ field }) => (
              <Checkbox
                id="acceptsOffers"
                checked={!!field.value}
                onCheckedChange={(checked: boolean | string) => field.onChange(!!checked)}
                className="mt-0.5"
              />
            )}
          />
          <div className="space-y-1">
            <Label htmlFor="acceptsOffers" className="cursor-pointer leading-snug">
              {t('form.acceptsOffers')}
            </Label>
            <p className="text-xs text-muted-foreground">{t('form.acceptsOffersHint')}</p>
          </div>
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="minimumPrice">{t('form.minimumPrice')}</Label>
        <AmountInput
          id="minimumPrice"
          name="minimumPrice"
          placeholder={t('form.minimumPlaceholder')}
        />
        <p className="text-xs text-muted-foreground">{t('form.minimumHint')}</p>
        {errors.minimumPrice && <FieldError>{errors.minimumPrice.message as string}</FieldError>}
      </div>
    </div>
  );
}
