import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { WelcomeText } from '../../../../components/events/WelcomeText';
import { FieldError } from '../../../../components/ui/field-error';
import { LabelWithInfo } from '../../../../components/ui/info-tip';
import { Textarea } from '../../../../components/ui/text-area';
import { TextLength } from '../../../../components/ui/text-length';
import { TEXT_LIMITS } from '../../../../shared/textLimits';

/** What sellers read once they are in (#447), with a preview of how they see it. */
export function EditEventWelcome() {
  const { t } = useTranslation('organizer');
  const {
    register,
    watch,
    formState: { errors },
  } = useFormContext();
  const text = (watch('welcomeText') as string | undefined) ?? '';
  return (
    <div className="space-y-2">
      <LabelWithInfo htmlFor="welcomeText" info={t('welcomeText.info')}>
        {t('welcomeText.label')}
      </LabelWithInfo>
      <Textarea
        id="welcomeText"
        {...register('welcomeText')}
        maxLength={TEXT_LIMITS.eventWelcome}
        placeholder={t('welcomeText.placeholder')}
        rows={4}
      />
      <TextLength value={text} limit="eventWelcome" />
      {errors.welcomeText && <FieldError>{errors.welcomeText.message as string}</FieldError>}
      {text.trim() && (
        <div className="space-y-1.5 pt-2">
          <p className="text-xs font-medium text-muted-foreground">{t('welcomeText.preview')}</p>
          <WelcomeText text={text} />
        </div>
      )}
    </div>
  );
}
