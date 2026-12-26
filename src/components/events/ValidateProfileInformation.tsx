import { useEffect } from 'react';
import { Button } from '../ui/button';
import { ProfileAddressFields, ProfileNameFields } from '../profile/ProfileFields';
import { useMutation } from '../../lib/api/react';
import { api } from '../../lib/api/functions';
import type { Doc } from '../../lib/api/types';
import { toast } from 'sonner';
import z from 'zod';
import { useForm } from 'react-hook-form';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { useTranslation } from 'react-i18next';
import i18n from '../../i18n';
import { personNameLimit } from '../../lib/personName';
import { isPostalCodeValid } from '../../shared/constants';

/** Error text in the current language, read when validating */
const msg = (key: string, ns = 'events') => ({
  error: () => i18n.t(key as never, { ns }) as string,
});

const profileSchema = z.object({
  firstName: z.string().trim().min(1, msg('profile.firstNameRequired')),
  lastName: z.string().trim().min(1, msg('profile.lastNameRequired')),
  phone: z
    .string()
    .trim()
    .min(1, msg('profile.phoneRequired'))
    .regex(/^\+?[0-9\s\-()]{7,20}$/, msg('profile.invalidPhone', 'account')),
  street: z.string().trim().min(1, msg('profile.streetRequired')),
  city: z.string().trim().min(1, msg('profile.cityRequired')),
  zipCode: z.string().trim().min(1, msg('profile.invalidZip', 'account')),
  country: z.string().trim().min(1, msg('profile.countryRequired')),
});

const basicProfileSchema = profileSchema.pick({
  firstName: true,
  lastName: true,
  phone: true,
});

const addressProfileSchema = profileSchema
  .pick({
    street: true,
    city: true,
    zipCode: true,
    country: true,
  })
  .refine((address) => isPostalCodeValid(address.zipCode, address.country), {
    path: ['zipCode'],
    ...msg('profile.invalidZip', 'account'),
  });

type ProfileFormData = z.infer<typeof profileSchema>;
type BasicProfileFormData = z.infer<typeof basicProfileSchema>;
type AddressProfileFormData = z.infer<typeof addressProfileSchema>;

interface ValidateProfileInformationProps {
  missingProfileData: string[];
  user: Doc<'users'>;
}

export function ValidateProfileInformation({
  missingProfileData,
  user,
}: ValidateProfileInformationProps) {
  const { t } = useTranslation('events');
  const updateProfile = useMutation(api.users.update);

  const showCard1 = missingProfileData.some((field) =>
    ['firstName', 'lastName', 'phone'].includes(field)
  );
  const showCard2 = missingProfileData.some((field) =>
    ['street', 'city', 'zipCode', 'country'].includes(field)
  );

  const currentStep = showCard1 ? 'basic' : showCard2 ? 'address' : 'done';

  const {
    register,
    reset,
    resetField,
    getValues,
    setError,
    clearErrors,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ProfileFormData>({
    mode: 'onTouched',
  });

  // Live updates fill the form, but never over what the user is typing
  useEffect(() => {
    if (isDirty) return;
    reset({
      firstName: user.firstName ?? '',
      lastName: user.lastName ?? '',
      phone: user.phone ?? '',
      street: user.street ?? '',
      city: user.city ?? '',
      zipCode: user.zipCode ?? '',
      country: user.country || 'DE',
    });
  }, [user, isDirty, reset]);

  // Only the saved fields: the live update may have opened the next step before the answer
  // to this one arrived, and what is typed there must stay
  const markSaved = (saved: Partial<ProfileFormData>) => {
    for (const [name, value] of Object.entries(saved)) {
      resetField(name as keyof ProfileFormData, { defaultValue: value });
    }
  };

  const applyZodErrors = (
    result: z.ZodSafeParseError<BasicProfileFormData | AddressProfileFormData>
  ) => {
    for (const issue of result.error.issues) {
      const fieldName = issue.path[0];
      if (typeof fieldName === 'string') {
        setError(fieldName as keyof ProfileFormData, {
          type: 'manual',
          message: issue.message,
        });
      }
    }
  };

  const onSubmit = async () => {
    try {
      clearErrors();

      if (currentStep === 'basic') {
        const values: BasicProfileFormData = {
          firstName: getValues('firstName'),
          lastName: getValues('lastName'),
          phone: getValues('phone'),
        };

        const result = basicProfileSchema
          .extend({
            firstName: basicProfileSchema.shape.firstName.refine(
              ...personNameLimit(user.firstName)
            ),
            lastName: basicProfileSchema.shape.lastName.refine(...personNameLimit(user.lastName)),
          })
          .safeParse(values);

        if (!result.success) {
          applyZodErrors(result);
          return;
        }

        await updateProfile(result.data);
        markSaved(result.data);
        return;
      }

      if (currentStep === 'address') {
        const values: AddressProfileFormData = {
          street: getValues('street'),
          city: getValues('city'),
          zipCode: getValues('zipCode'),
          country: getValues('country'),
        };

        const result = addressProfileSchema.safeParse(values);

        if (!result.success) {
          applyZodErrors(result);
          return;
        }

        await updateProfile(result.data);
        markSaved(result.data);
      }
    } catch (error: unknown) {
      console.error('Failed to update profile:', error);
      toast.error(t('profile.saveFailed', { ns: 'account' }), {
        description: getUserFacingErrorMessage(error),
      });
    }
  };

  if (currentStep === 'done') {
    return null;
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit();
      }}
      className="space-y-8"
      data-testid={`join-event-form`}
    >
      {currentStep == 'basic' && (
        <div className="space-y-4">
          <ProfileNameFields register={register} errors={errors} />
        </div>
      )}
      {currentStep == 'address' && (
        <div className="space-y-4" data-testid="join-event-address-form">
          <ProfileAddressFields register={register} errors={errors} savedCountry={user.country} />
        </div>
      )}

      <div className="pt-2">
        <Button type="submit" disabled={isSubmitting} className="w-full md:w-auto md:px-8">
          {isSubmitting
            ? t('actions.saving', { ns: 'common' })
            : currentStep === 'basic'
              ? t('profile.next')
              : t('profile.saveAddress')}
        </Button>
      </div>
    </form>
  );
}
