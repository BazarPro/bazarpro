import { FieldError } from '../../../../components/ui/field-error';
import { useFormContext } from 'react-hook-form';
import { TextLength } from '../../../../components/ui/text-length';
import { TEXT_LIMITS } from '../../../../shared/textLimits';
import { Label } from '../../../../components/ui/label';
import { AmountInput } from '../../../../components/ui/amount-input';
import { Input } from '../../../../components/ui/input';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import {
  MyProductCategoryFields,
  MyProductDescription,
  MyProductNegotiation,
} from './MyProductExtras';
import { CategoryPicker } from '../../../../components/products/CategoryPicker';
import { ConditionPicker } from '../../../../components/products/ConditionPicker';
import { isCategoryAllowed } from '../../../../shared/categoryTree';
import { categoryName } from '../../../../i18n/categories';
import { useTranslation } from 'react-i18next';
import { FormSkeleton, Loading } from '../../../../components/ui/loading';
import type { ReactNode } from 'react';
import { itemEarnings, type EarningsEvent } from '../../../../lib/itemEarnings';
import { formatPrice } from '../../../../lib/utils';

/**
 * The facts of an item, in the order people think of them: what it is, what it costs,
 * which kind, in what condition, then the optional description and negotiation.
 * `allowOffers`: false for walk-in sellers, see MyProductNegotiation. `requiredFields`:
 * category fields a chosen bazaar requires. `fixedFields`: set while a bazaar keeps a
 * record of the item; title, category, price and these fields cannot change then.
 * `handedIn`: at a bazaar right now, only description and negotiation can still change.
 * `negotiation`: the negotiation box, or what to show instead (e.g. a button to open it).
 * `description`: the same for the description.
 * `bazaars`: the chosen bazaars; only categories all of them take can be picked.
 */
export function MyProductBasicInfo({
  allowOffers = true,
  requiredFields,
  fixedFields,
  handedIn = false,
  negotiation,
  description,
  bazaars = [],
}: {
  allowOffers?: boolean;
  requiredFields?: string[];
  fixedFields?: string[];
  handedIn?: boolean;
  negotiation?: ReactNode;
  description?: ReactNode;
  bazaars?: (EarningsEvent & { title: string; categories?: string[] })[];
}) {
  const fixed = handedIn || fixedFields !== undefined;
  const { t } = useTranslation('seller');
  const {
    register,
    setValue,
    watch,
    formState: { errors },
  } = useFormContext();

  const categoryList = useQuery(api.categories.getAllCategories);

  // Watch values for controlled components like Select
  const categoryId = watch('categoryId');
  const condition = watch('condition');
  // With several bazaars there is no one answer
  const earnings =
    bazaars.length === 1 ? itemEarnings(Number(watch('price')), bazaars[0]) : undefined;
  // Only categories every chosen bazaar takes
  const restricting = bazaars.filter((event) => (event.categories?.length ?? 0) > 0);
  const restricted = restricting.length > 0;
  const isAllowed = (id: string) =>
    restricting.every((event) => isCategoryAllowed(id, event.categories, categoryList));
  const chosenCategory = categoryList?.find((category) => category._id === categoryId);
  const refusedBy =
    chosenCategory && !fixed
      ? restricting.find(
          (event) => !isCategoryAllowed(chosenCategory._id, event.categories, categoryList)
        )
      : undefined;

  if (!categoryList) {
    return (
      <Loading>
        <FormSkeleton fields={4} />
      </Loading>
    );
  }

  return (
    <div className="bg-card rounded-xl border p-5 space-y-5 sm:p-6">
      <div className="space-y-2">
        <Label htmlFor="title">{t('form.name')}</Label>
        <Input
          id="title"
          aria-invalid={!!errors.title}
          aria-describedby={errors.title ? 'title-error' : undefined}
          readOnly={fixed}
          {...register('title')}
          maxLength={TEXT_LIMITS.itemTitle}
          placeholder={t('form.namePlaceholder')}
        />
        <TextLength value={watch('title')} limit="itemTitle" />
        {errors.title && <FieldError id="title-error">{errors.title.message as string}</FieldError>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="price">{t('form.price')}</Label>
          <div className="relative">
            <AmountInput
              id="price"
              name="price"
              aria-invalid={!!errors.price}
              aria-describedby={errors.price ? 'price-error' : undefined}
              readOnly={fixed}
              placeholder="0,00"
              className="pr-8 tabular-nums"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
              €
            </span>
          </div>
          {errors.price ? (
            <FieldError id="price-error">{errors.price.message as string}</FieldError>
          ) : (
            !fixed && (
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {!earnings
                  ? t('form.priceHint')
                  : earnings.keeps < 0
                    ? t('form.feesAbovePrice', { fee: formatPrice(earnings.fees) })
                    : earnings.fees > 0
                      ? t('form.youGet', {
                          amount: formatPrice(earnings.keeps),
                          fee: formatPrice(earnings.fees),
                        })
                      : t('form.youGetAll')}
              </p>
            )
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="categoryId">{t('form.category')}</Label>
          <CategoryPicker
            id="categoryId"
            errorId="category-error"
            categories={categoryList}
            value={categoryId || undefined}
            disabled={fixed}
            invalid={!!errors.categoryId || !!refusedBy}
            isAllowed={isAllowed}
            placeholder={t('form.chooseCategory')}
            onChange={(id) =>
              setValue('categoryId', id, { shouldValidate: true, shouldDirty: true })
            }
          />
          {errors.categoryId ? (
            <FieldError id="category-error">{errors.categoryId.message as string}</FieldError>
          ) : refusedBy ? (
            <FieldError id="category-error">
              {t('form.categoryNotAllowed', {
                category: categoryName(chosenCategory!),
                event: refusedBy.title,
              })}
            </FieldError>
          ) : (
            restricted &&
            !fixed && (
              <p className="text-xs text-muted-foreground">
                {t('form.categoriesOfBazaar', {
                  events: restricting.map((event) => event.title).join(', '),
                })}
              </p>
            )
          )}
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium leading-none">{t('form.condition')}</legend>
        <ConditionPicker
          disabled={handedIn}
          errorId={errors.condition ? 'condition-error' : undefined}
          value={condition}
          label={t('form.condition')}
          onChange={(value) =>
            setValue('condition', value, { shouldValidate: true, shouldDirty: true })
          }
        />
        {errors.condition && (
          <FieldError id="condition-error">{errors.condition.message as string}</FieldError>
        )}
      </fieldset>

      <MyProductCategoryFields
        requiredFields={requiredFields}
        fixedFields={fixedFields}
        allFixed={handedIn}
      />

      {description === undefined ? <MyProductDescription /> : description}

      {negotiation === undefined ? <MyProductNegotiation allowOffers={allowOffers} /> : negotiation}
    </div>
  );
}
