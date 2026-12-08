import { FieldError } from '../../../../components/ui/field-error';
import { useFormContext } from 'react-hook-form';
import { Label } from '../../../../components/ui/label';
import { ImageUpload } from '../../../../components/ui/ImageUpload';
import type { Id } from '../../../../lib/api/types';
import { useTranslation } from 'react-i18next';
import { MyProductPhotoSuggestions } from './MyProductPhotoSuggestions';

interface MyProductEditImagesProps {
  existingImageUrls: string[];
  setExistingImageIds: (ids: Id<'_storage'>[]) => void;
  existingImageIds: Id<'_storage'>[];
  /** Titles of the chosen events that require a photo; photos are optional otherwise. */
  eventsRequiringPhoto?: string[];
  /** The chosen bazaars, for the categories suggested from the photo */
  bazaars?: { categories?: string[] }[];
  /** Title and category are fixed: no suggestions from the photo */
  fixed?: boolean;
  /** Photos come first (new item): tell what a photo is good for */
  hint?: boolean;
}

export function MyProductEditImages({
  existingImageUrls,
  setExistingImageIds,
  existingImageIds,
  eventsRequiringPhoto = [],
  bazaars,
  fixed,
  hint,
}: MyProductEditImagesProps) {
  const { t } = useTranslation('seller');
  const {
    setValue,
    formState: { errors },
    trigger,
    getValues,
  } = useFormContext();

  const handleFilesChange = (files: File[]) => {
    setValue('imageFiles', files, { shouldDirty: true, shouldValidate: true });
  };

  const handleRemoveExistingImage = (index: number) => {
    const newExistingImageIds = existingImageIds.filter((_, i) => i !== index);
    setExistingImageIds(newExistingImageIds);
    setValue('imageFiles', getValues('imageFiles'), { shouldValidate: true });
    void trigger('imageFiles');
  };

  const imageError =
    errors.imageFiles && 'message' in errors.imageFiles ? errors.imageFiles.message : undefined;

  return (
    <div className="bg-card rounded-xl border p-6 space-y-6">
      <div className="space-y-2">
        <Label>
          {eventsRequiringPhoto.length > 0 ? t('form.images') : t('form.imagesOptional')}
        </Label>
        {eventsRequiringPhoto.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {t('form.photoRequiredBy', { events: eventsRequiringPhoto.join(', ') })}
          </p>
        )}
        <ImageUpload
          onFilesChange={handleFilesChange}
          initialImageUrls={existingImageUrls}
          onRemoveExistingImage={handleRemoveExistingImage}
        />
        {imageError && <FieldError>{String(imageError)}</FieldError>}
        <MyProductPhotoSuggestions bazaars={bazaars} fixed={fixed} hint={hint} />
      </div>
    </div>
  );
}
