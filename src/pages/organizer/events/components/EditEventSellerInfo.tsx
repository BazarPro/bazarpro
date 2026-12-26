import { FormSection } from '../../../../components/ui/form-section';
import { useFormContext } from 'react-hook-form';
import { dayBeforeInfo } from '../../../../shared/reminderContent';
import { mailT } from '../../../../shared/i18n';
import { currentLocale } from '../../../../i18n';
import {
  datesFromForm,
  isComplete,
  logisticsFromForm,
  type DateForm,
  type LogisticsForm,
} from '../../../../lib/sellerLogistics';
import { useTranslation } from 'react-i18next';
import { CalendarDays, Mail, Package, Truck } from 'lucide-react';
import { InfoTip } from '../../../../components/ui/info-tip';
import { splitLocal } from '../../../../lib/eventDates';
import { TimeRangeFields } from './TimeRangeFields';
import { EditEventExtraDates } from './EditEventExtraDates';
import { EditEventWelcome } from './EditEventWelcome';
import { FeatureToggle } from './EditEventFeatures';
import { useParams } from 'react-router-dom';

/**
 * Every date besides the bazaar itself and the organizer's text to the sellers. Drop-off,
 * pickup and, if wanted, the text go into the mail on the evening before the bazaar and the
 * pickup reminder; the organizer sees a preview.
 */
export function EditEventSellerInfo() {
  const { t } = useTranslation('organizer');
  const { watch } = useFormContext();
  const { eventId } = useParams();
  const logistics = watch('sellerLogistics') as LogisticsForm;
  // Sellers stand at their items: the same times are setup and teardown (#299)
  const directSale = !!watch('features.directSale');
  const [title, location, startDate, endDate, contactInfo] = watch([
    'title',
    'location',
    'startDate',
    'endDate',
    'contactInfo',
  ]) as string[];

  const extraDates = watch('features.extraDates') as DateForm[] | undefined;
  const [text, inReminders] = watch(['welcomeText', 'welcomeInReminders']) as [string?, boolean?];

  const start = startDate ? new Date(startDate).getTime() : NaN;
  const end = endDate ? new Date(endDate).getTime() : NaN;
  // The organizer previews the mail in the language of the app
  const mail = mailT(currentLocale());
  const preview =
    Number.isFinite(start) && Number.isFinite(end)
      ? dayBeforeInfo(
          {
            _id: 'preview',
            title: title || mail('reminder.previewTitle'),
            location: location || '–',
            startDate: start,
            endDate: end,
            contactInfo: contactInfo ?? '',
            directSale,
            sellerLogistics: logisticsFromForm(logistics),
            features: { extraDates: datesFromForm((extraDates ?? []).filter(isComplete)) },
            text: inReminders ? text : undefined,
          },
          { itemCount: 12, sellerNumber: 17 },
          mail
        )
      : null;

  return (
    <FormSection>
      <section className="space-y-3">
        <h3 className="flex items-center gap-1.5 font-sans text-sm font-medium">
          <CalendarDays className="h-4 w-4 text-primary" />
          {t('extraDates.title')}
          <InfoTip>{t('extraDates.info')}</InfoTip>
        </h3>
        <div className="rounded-lg border p-4">
          <TimeRangeFields
            id="dropoff"
            label={t(directSale ? 'logistics.setup' : 'logistics.dropoff')}
            icon={<Truck className="h-4 w-4 text-primary" />}
            startName="sellerLogistics.dropoffStart"
            endName="sellerLogistics.dropoffEnd"
            offName="sellerLogistics.dropoffOff"
            defaultDay={splitLocal(startDate).date}
          />
        </div>
        <div className="rounded-lg border p-4">
          <TimeRangeFields
            id="pickup"
            label={t(directSale ? 'logistics.teardown' : 'logistics.pickup')}
            icon={<Package className="h-4 w-4 text-primary" />}
            startName="sellerLogistics.pickupStart"
            endName="sellerLogistics.pickupEnd"
            offName="sellerLogistics.pickupOff"
            defaultDay={splitLocal(endDate).date}
          />
        </div>
        <EditEventExtraDates />
      </section>
      <FeatureToggle name="timeSlots" title={t('slots.switch')} description={t('slots.switchText')}>
        {/* The slots themselves are not part of this form: people book them meanwhile */}
        <p className="text-sm text-muted-foreground">
          {t(eventId ? 'slots.switchNext' : 'slots.switchNextNew')}
        </p>
      </FeatureToggle>
      <EditEventWelcome />
      {preview && (
        <details className="rounded-md border bg-muted/30 p-4 text-sm">
          <summary className="flex cursor-pointer items-center gap-2 font-medium">
            <Mail className="h-4 w-4 text-primary" />
            {t('logistics.preview')}
            <InfoTip>{t(directSale ? 'logistics.introDirect' : 'logistics.intro')}</InfoTip>
          </summary>
          <div className="mt-3 space-y-2">
            <p className="text-xs text-muted-foreground">
              {t('logistics.subject', { subject: preview.subject })}
            </p>
            <p className="font-semibold">{preview.heading}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              {preview.details?.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className="font-medium">{row.value}</dd>
                </div>
              ))}
            </dl>
            {preview.paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
            <p className="text-xs text-muted-foreground">{t('logistics.example')}</p>
          </div>
        </details>
      )}
    </FormSection>
  );
}
