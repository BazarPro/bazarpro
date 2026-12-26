import { useFormContext } from 'react-hook-form';
import { SwitchField } from './EditEventFeatures';
import { useTranslation } from 'react-i18next';
import { WelcomeText } from '../../../../components/events/WelcomeText';
import { FieldError } from '../../../../components/ui/field-error';
import { LabelWithInfo } from '../../../../components/ui/info-tip';
import { Textarea } from '../../../../components/ui/text-area';
import { TextLength } from '../../../../components/ui/text-length';
import { TEXT_LIMITS } from '../../../../shared/textLimits';

/**
 * The organizer's text to the sellers (#447), with a preview of how they see it: once they
 * are in, and in the reminders as well if wanted.
 */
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
        <SwitchField
          name="welcomeInReminders"
          title={t('welcomeText.inReminders')}
          description={t('welcomeText.inRemindersText')}
        />
      )}
      {text.trim() && (
        <div className="space-y-1.5 pt-2">
          <p className="text-xs font-medium text-muted-foreground">{t('welcomeText.preview')}</p>
          <WelcomeText text={text} />
        </div>
      )}
    </div>
  );
}
