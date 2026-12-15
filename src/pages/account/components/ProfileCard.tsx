import { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery } from '../../../lib/api/react';
import { api } from '../../../lib/api/functions';
import { FormSaveBar } from '../../../components/ui/form-save-bar';
import { Separator } from '../../../components/ui/separator';
import { FormSection } from '../../../components/ui/form-section';
import { ProfileAddressFields, ProfileNameFields } from '../../../components/profile/ProfileFields';
import { Lock, User } from 'lucide-react';
import { toast } from 'sonner';
import type { Doc } from '../../../lib/api/types';
import { getUserFacingErrorMessage } from '../../../lib/errors';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Alert, AlertDescription } from '../../../components/ui/alert';
import { isPostalCodeValid } from '../../../shared/constants';

function buildProfileSchema(t: TFunction<'account'>) {
  const schema = z.object({
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    phone: z
      .string()
      .optional()
      .refine((val) => !val || /^\+?[0-9\s\-()]{7,20}$/.test(val), {
        message: t('profile.invalidPhone'),
      }),
    street: z.string().optional(),
    city: z.string().optional(),
    zipCode: z.string().optional(),
    country: z.string().optional(),
  });
  return schema.refine(({ zipCode, country }) => !zipCode || isPostalCodeValid(zipCode, country), {
    path: ['zipCode'],
    message: t('profile.invalidZip'),
  });
}

type ProfileFormData = z.infer<ReturnType<typeof buildProfileSchema>>;

interface ProfileCardProps {
  user: Doc<'users'>;
}

export function ProfileCard({ user }: ProfileCardProps) {
  const { t } = useTranslation('account');
  const profileSchema = useMemo(() => buildProfileSchema(t), [t]);
  const updateProfile = useMutation(api.users.update);
  // A bazaar keeps a record of the seller: name and address stay as registered
  const fixed = useQuery(api.users.isMyProfileFixed) === true;
  // A bazaar for its region let the seller in by postal code and country (#304)
  const regionFixed = useQuery(api.users.isMyPostalCodeFixed) === true;
  const postalCodeFixed = fixed || regionFixed;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ProfileFormData>({
    resolver: zodResolver(profileSchema),
    mode: 'onTouched',
  });

  // Live updates of the account fill the form, but never over what the user is typing
  useEffect(() => {
    if (user && !isDirty) {
      reset({
        firstName: user.firstName ?? '',
        lastName: user.lastName ?? '',
        phone: user.phone ?? '',
        street: user.street ?? '',
        city: user.city ?? '',
        zipCode: user.zipCode ?? '',
        country: user.country ?? '',
      });
    }
  }, [user, reset, isDirty]);

  const onSubmit = async (data: ProfileFormData) => {
    try {
      await updateProfile(data);
      toast.success(t('profile.saved'));
      reset(data);
    } catch (error: unknown) {
      console.error('Failed to update profile:', error);
      toast.error(t('profile.saveFailed'), {
        description: getUserFacingErrorMessage(error),
      });
    }
  };

  return (
    <FormSection icon={User} title={t('profile.title')}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        {fixed && (
          <Alert>
            <Lock className="h-4 w-4" />
            <AlertDescription>{t('profile.fixed')}</AlertDescription>
          </Alert>
        )}
        {regionFixed && !fixed && (
          <Alert>
            <Lock className="h-4 w-4" />
            <AlertDescription>{t('profile.postalCodeFixed')}</AlertDescription>
          </Alert>
        )}
        <div className="space-y-4">
          <ProfileNameFields register={register} errors={errors} readOnly={fixed} />
        </div>

        <Separator />

        <div className="space-y-4">
          <ProfileAddressFields
            register={register}
            errors={errors}
            savedCountry={user.country}
            countryEmptyLabel={t('profile.countryNone')}
            readOnly={fixed}
            postalCodeFixed={postalCodeFixed}
          />
        </div>

        <FormSaveBar
          dirty={isDirty}
          saving={isSubmitting}
          disabled={!isDirty}
          onDiscard={() => reset()}
          saveLabel={t('profile.save')}
        />
      </form>
    </FormSection>
  );
}
