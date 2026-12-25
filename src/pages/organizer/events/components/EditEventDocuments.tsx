import { Eye } from 'lucide-react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { DocumentUpload } from '../../../../components/documents/DocumentUpload';
import { FieldError } from '../../../../components/ui/field-error';
import { FormSection } from '../../../../components/ui/form-section';
import { LabelWithInfo } from '../../../../components/ui/info-tip';
import { Notice } from '../../../../components/ui/notice';
import { useInstanceConfig } from '../../../../hooks/useInstanceConfig';
import type { DraftDocument } from '../../../../lib/documents';
import type { EventVisibility } from '../../../../shared/constants';
import { MAX_EVENT_DOCUMENTS } from '../../../../shared/documents';

/**
 * Flyer, rules and the like on the page of the bazaar. Says who will see the files, as the
 * visibility is chosen right now. A card of the settings, or `bare` in one of the wizard.
 */
export function EditEventDocuments({
  published = false,
  bare = false,
}: {
  published?: boolean;
  bare?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const { brand } = useInstanceConfig();
  const { watch, getValues, setValue, formState } = useFormContext<{
    documents?: DraftDocument[];
    visibility: EventVisibility;
  }>();
  const documents = watch('documents') ?? [];
  const error = formState.errors.documents;

  const content = (
    <>
      <DocumentUpload
        value={documents}
        onChange={(update) =>
          setValue('documents', update(getValues('documents') ?? []), {
            shouldDirty: true,
            shouldValidate: !!error,
          })
        }
        max={MAX_EVENT_DOCUMENTS}
        sortable
      />
      <FieldError>{error?.message}</FieldError>
      {documents.length > 0 && (
        <Notice icon={Eye}>
          {t(`documents.seenBy.${watch('visibility')}`, { brand })}
          {!published && ` ${t('documents.notYet')}`}
        </Notice>
      )}
      {/* While creating, saved documents can only come from the bazaar it is copied from */}
      {bare && documents.some((document) => document.documentId && !document.fileId) && (
        <Notice variant="warning">{t('documents.copied')}</Notice>
      )}
    </>
  );

  if (!bare) {
    return (
      <FormSection title={t('documents.title')} info={t('documents.info')}>
        {content}
      </FormSection>
    );
  }
  return (
    <div role="group" aria-label={t('documents.title')} className="space-y-3 border-t pt-4">
      <LabelWithInfo info={t('documents.info')}>{t('documents.title')}</LabelWithInfo>
      {content}
    </div>
  );
}
