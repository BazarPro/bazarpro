import type { ReactNode } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { TEXT_LIMITS } from '../../shared/textLimits';
import { CountrySelect } from '../ui/country-select';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { cn } from '../../lib/utils';

type ProfileField = 'firstName' | 'lastName' | 'phone' | 'street' | 'zipCode' | 'city' | 'country';

/** What both profile forms (the account and joining a bazaar) hand to their fields */
interface ProfileFieldsProps {
  register: (name: ProfileField) => UseFormRegisterReturn;
  errors: Partial<Record<ProfileField, { message?: string }>>;
}

function Field({
  name,
  errors,
  className,
  children,
}: {
  name: ProfileField;
  errors: ProfileFieldsProps['errors'];
  className?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation('account');
  return (
    <div className={cn('space-y-2', className)}>
      <Label htmlFor={name}>{t(`profile.${name}`)}</Label>
      {children}
      {errors[name] && <p className="text-xs text-destructive">{errors[name].message}</p>}
    </div>
  );
}

/** First and last name and phone; `readOnly` keeps the name as a bazaar registered it */
export function ProfileNameFields({
  register,
  errors,
  readOnly,
}: ProfileFieldsProps & { readOnly?: boolean }) {
  const { t } = useTranslation('account');
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {(['firstName', 'lastName'] as const).map((name) => (
        <Field key={name} name={name} errors={errors}>
          <Input
            id={name}
            maxLength={TEXT_LIMITS.personName}
            placeholder={t(`profile.${name}Placeholder`)}
            readOnly={readOnly}
            {...register(name)}
          />
        </Field>
      ))}
      <Field name="phone" errors={errors} className="md:col-span-2">
        <Input id="phone" placeholder={t('profile.phonePlaceholder')} {...register('phone')} />
      </Field>
    </div>
  );
}

/**
 * Street, postal code, town and country. `readOnly`: street and town as a bazaar
 * registered them; `postalCodeFixed`: postal code and country, which let the seller in.
 */
export function ProfileAddressFields({
  register,
  errors,
  savedCountry,
  countryEmptyLabel,
  readOnly,
  postalCodeFixed,
}: ProfileFieldsProps & {
  savedCountry?: string;
  countryEmptyLabel?: string;
  readOnly?: boolean;
  postalCodeFixed?: boolean;
}) {
  const { t } = useTranslation('account');
  const text = (name: 'street' | 'zipCode' | 'city', locked?: boolean) => (
    <Field name={name} errors={errors}>
      <Input
        id={name}
        placeholder={t(`profile.${name}Placeholder`)}
        readOnly={locked}
        {...register(name)}
      />
    </Field>
  );
  return (
    <>
      {text('street', readOnly)}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {text('zipCode', postalCodeFixed)}
        {text('city', readOnly)}
      </div>
      <Field name="country" errors={errors}>
        <CountrySelect
          id="country"
          saved={savedCountry}
          emptyLabel={countryEmptyLabel}
          disabled={postalCodeFixed}
          {...register('country')}
        />
      </Field>
    </>
  );
}
