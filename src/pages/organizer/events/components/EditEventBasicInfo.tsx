import { FormSection } from '../../../../components/ui/form-section';
import { FieldError } from '../../../../components/ui/field-error';
import { useEffect, useState, type ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import { TextLength } from '../../../../components/ui/text-length';
import { TEXT_LIMITS } from '../../../../shared/textLimits';
import {
  Bold,
  CalendarDays,
  Heading2,
  Heading3,
  Italic,
  Link,
  List,
  MapPin,
  Pilcrow,
  type LucideIcon,
} from 'lucide-react';
import { Input } from '../../../../components/ui/input';
import { TimeInput } from '../../../../components/ui/time-input';
import { Label } from '../../../../components/ui/label';
import { LockedChip } from '../../../../components/ui/locked-chip';
import { Textarea } from '../../../../components/ui/text-area';
import { Button } from '../../../../components/ui/button';
import { ImageUpload } from '../../../../components/ui/ImageUpload';
import { SafeMarkdown } from '../../../../components/markdown/SafeMarkdown';
import { IMAGE_UPLOAD_MAX_HEIGHT, IMAGE_UPLOAD_MAX_WIDTH } from '../../../../lib/imageProcessing';
import { Trans, useTranslation } from 'react-i18next';
import { CountrySelect } from '../../../../components/ui/country-select';
import { Checkbox } from '../../../../components/ui/checkbox';
import { InfoTip, LabelWithInfo } from '../../../../components/ui/info-tip';
import { Notice } from '../../../../components/ui/notice';
import { cn } from '../../../../lib/utils';
import {
  addToTime,
  DEFAULT_DURATION_MINUTES,
  DEFAULT_START_TIME,
  joinLocal,
  splitLocal,
  type EventTimes,
} from '../../../../lib/eventDates';

interface EditEventBasicInfoProps {
  initialCoverImageUrl?: string | null;
  /** Running events keep their dates (read-only, still submitted). */
  lockDates?: boolean;
  /** The wizard asks for the pictures in its last step */
  allowCoverImage?: boolean;
  /** Settings that need the dates, e.g. the discount start in the wizard */
  afterDates?: ReactNode;
  /** The wizard asks for date and place first, for the description later */
  parts?: BasicInfoPart[];
  /** Times of the bazaar this one is copied from: filled in once a day is picked */
  usualTimes?: EventTimes;
  /** More fields at the end of the card, e.g. the contact on the edit page */
  children?: ReactNode;
}

/** A date or time written in a text: "10 Uhr", "9:30", "14.3.", "10 am" */
const TIME_IN_TEXT = /\d\s*(uhr|[ap]m)\b|\d[:.]\d\d\b|\b\d{1,2}\.\s?\d{1,2}\./i;

export type BasicInfoPart = 'when' | 'description';

export function EditEventBasicInfo({
  initialCoverImageUrl,
  lockDates = false,
  allowCoverImage = true,
  afterDates,
  parts = ['when', 'description'],
  usualTimes,
  children,
}: EditEventBasicInfoProps) {
  const { t } = useTranslation('organizer');
  const {
    register,
    setValue,
    getValues,
    watch,
    formState: { errors },
  } = useFormContext();
  const [descriptionMode, setDescriptionMode] = useState<'edit' | 'preview'>('edit');
  const descriptionValue = watch('description') || '';
  const descriptionField = register('description');
  const addressErrors = errors.address as
    | Partial<Record<'street' | 'postalCode' | 'city' | 'country', { message?: string }>>
    | undefined;
  const pendingImage = watch('coverImageFile') as File | undefined;
  const initialImageUrls =
    initialCoverImageUrl && !pendingImage && !watch('removeCoverImage')
      ? [initialCoverImageUrl]
      : [];

  const handleFilesChange = (files: File[]) => {
    const nextFile = files[0];
    setValue('coverImageFile', nextFile ?? undefined, { shouldDirty: true });
    if (nextFile) {
      setValue('removeCoverImage', false, { shouldDirty: true });
      return;
    }
    if (initialCoverImageUrl) {
      setValue('removeCoverImage', true, { shouldDirty: true });
    }
  };

  const handleRemoveExistingImage = (index: number) => {
    void index;
    setValue('removeCoverImage', true, { shouldDirty: true });
    setValue('coverImageFile', undefined, { shouldDirty: true });
  };

  const insertMarkdown = (
    type: 'bold' | 'italic' | 'list' | 'link' | 'h2' | 'h3' | 'paragraph'
  ) => {
    const textarea = document.getElementById('description') as HTMLTextAreaElement | null;
    const current = getValues('description') || '';

    if (!textarea) {
      return;
    }

    const start = textarea.selectionStart ?? current.length;
    const end = textarea.selectionEnd ?? current.length;
    const selected = current.slice(start, end) || 'Text';

    let replacement = selected;
    switch (type) {
      case 'bold':
        replacement = `**${selected}**`;
        break;
      case 'italic':
        replacement = `*${selected}*`;
        break;
      case 'list':
        replacement = `- ${selected}`;
        break;
      case 'link':
        replacement = `[${selected}](https://example.com)`;
        break;
      case 'h2':
        replacement = `## ${selected}`;
        break;
      case 'h3':
        replacement = `### ${selected}`;
        break;
      case 'paragraph':
        replacement = `\n\n${selected}\n\n`;
        break;
    }

    const nextValue = `${current.slice(0, start)}${replacement}${current.slice(end)}`;
    setValue('description', nextValue, { shouldDirty: true, shouldTouch: true });

    requestAnimationFrame(() => {
      textarea.focus();
      const cursor = start + replacement.length;
      textarea.setSelectionRange(cursor, cursor);
    });
  };

  const handleDescriptionTab = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab') {
      return;
    }
    e.preventDefault();

    const textarea = e.currentTarget;
    const current = getValues('description') || '';
    const start = textarea.selectionStart ?? current.length;
    const end = textarea.selectionEnd ?? current.length;
    const replacement = '  ';
    const nextValue = `${current.slice(0, start)}${replacement}${current.slice(end)}`;

    setValue('description', nextValue, { shouldDirty: true, shouldTouch: true });
    requestAnimationFrame(() => {
      const cursor = start + replacement.length;
      textarea.setSelectionRange(cursor, cursor);
    });
  };

  const toolbar: { type: Parameters<typeof insertMarkdown>[0]; label: string; icon: LucideIcon }[] =
    [
      { type: 'h2', label: 'H2', icon: Heading2 },
      { type: 'h3', label: 'H3', icon: Heading3 },
      { type: 'paragraph', label: t('basic.paragraph'), icon: Pilcrow },
      { type: 'bold', label: t('basic.bold'), icon: Bold },
      { type: 'italic', label: t('basic.italic'), icon: Italic },
      { type: 'list', label: t('basic.list'), icon: List },
      { type: 'link', label: t('basic.link'), icon: Link },
    ];

  const descriptionEditor = (
    <div className="space-y-2">
      <LabelWithInfo
        htmlFor="description"
        info={<Trans i18nKey="basic.markdownHint" ns="organizer" components={{ code: <code /> }} />}
      >
        {t('basic.description')}
      </LabelWithInfo>
      <div className="overflow-hidden rounded-md border border-input has-[[aria-invalid=true]]:border-destructive bg-input-background shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring">
        <div className="flex flex-wrap items-center gap-0.5 border-b bg-muted/40 px-1.5 py-1">
          {toolbar.map(({ type, label, icon: Icon }) => (
            <Button
              key={type}
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0"
              aria-label={label}
              title={label}
              disabled={descriptionMode === 'preview'}
              onClick={() => insertMarkdown(type)}
            >
              <Icon className="h-4 w-4" />
            </Button>
          ))}
          <div className="ml-auto flex rounded-md bg-muted p-0.5 text-xs">
            {(['edit', 'preview'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={descriptionMode === mode}
                onClick={() => setDescriptionMode(mode)}
                className={cn(
                  'rounded px-2.5 py-1 font-medium transition-colors',
                  descriptionMode === mode
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {mode === 'edit' ? t('basic.edit') : t('basic.preview')}
              </button>
            ))}
          </div>
        </div>
        {descriptionMode === 'edit' ? (
          <Textarea
            id="description"
            aria-invalid={!!errors.description}
            aria-describedby={errors.description ? 'description-error' : undefined}
            {...descriptionField}
            maxLength={TEXT_LIMITS.eventDescription}
            rows={8}
            className="min-h-48 rounded-none border-0 leading-relaxed shadow-none focus-visible:ring-0"
            onKeyDown={handleDescriptionTab}
            onBlur={(e) => {
              const sanitized = e.target.value.replace(/\t/g, '  ');
              if (sanitized !== e.target.value) {
                setValue('description', sanitized, { shouldDirty: true, shouldTouch: true });
              }
              descriptionField.onBlur(e);
            }}
          />
        ) : (
          <div className="min-h-48 p-4">
            {descriptionValue.trim() ? (
              <SafeMarkdown
                content={descriptionValue}
                className="leading-relaxed space-y-3 [&_ul]:list-disc [&_ol]:list-decimal [&_li]:ml-5 [&_h1]:text-2xl [&_h2]:text-xl [&_h3]:text-lg"
              />
            ) : (
              <p className="text-sm text-muted-foreground">{t('basic.noDescription')}</p>
            )}
          </div>
        )}
      </div>
      <TextLength value={descriptionValue} limit="eventDescription" />
      {/* Copied along with the text of the last bazaar (#476) */}
      {usualTimes && TIME_IN_TEXT.test(descriptionValue) && (
        <Notice>{t('form.copiedDescription')}</Notice>
      )}
      {errors.description && (
        <FieldError id="description-error">{errors.description.message as string}</FieldError>
      )}
    </div>
  );

  if (!parts.includes('when')) return descriptionEditor;

  return (
    <FormSection>
      <div className="space-y-2" data-onboarding-id="event-form-title">
        <Label htmlFor="title">{t('basic.eventTitle')}</Label>
        <Input
          id="title"
          aria-invalid={!!errors.title}
          aria-describedby={errors.title ? 'title-error' : undefined}
          {...register('title')}
          maxLength={TEXT_LIMITS.eventTitle}
          placeholder={t('basic.titlePlaceholder')}
        />
        <TextLength value={watch('title')} limit="eventTitle" />
        {errors.title && <FieldError id="title-error">{errors.title.message as string}</FieldError>}
      </div>

      {allowCoverImage && (
        <div className="space-y-2">
          <LabelWithInfo
            info={t('basic.imageHint', {
              width: IMAGE_UPLOAD_MAX_WIDTH,
              height: IMAGE_UPLOAD_MAX_HEIGHT,
            })}
          >
            {t('basic.cover')}
          </LabelWithInfo>
          {/* A thumbnail, not the whole width: the form stays in view */}
          <div className="max-w-sm">
            <ImageUpload
              key={pendingImage ? 'pending' : 'saved'}
              initialFiles={pendingImage ? [pendingImage] : []}
              onFilesChange={handleFilesChange}
              initialImageUrls={initialImageUrls}
              onRemoveExistingImage={handleRemoveExistingImage}
              maxFiles={1}
            />
          </div>
        </div>
      )}

      <EventDateFields lockDates={lockDates} usualTimes={usualTimes} />
      {afterDates}

      <fieldset className="space-y-3">
        <legend className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
          <MapPin className="h-4 w-4 text-primary" />
          {t('basic.place')}
          <InfoTip>{t('basic.addressHint')}</InfoTip>
        </legend>
        <div className="space-y-2">
          <Label htmlFor="location">{t('basic.location')}</Label>
          <Input
            id="location"
            aria-invalid={!!errors.location}
            aria-describedby={errors.location ? 'location-error' : undefined}
            {...register('location')}
            maxLength={TEXT_LIMITS.eventLocation}
            placeholder={t('basic.locationPlaceholder')}
          />
          <TextLength value={watch('location')} limit="eventLocation" />
          {errors.location && (
            <FieldError id="location-error">{errors.location.message as string}</FieldError>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="street">{t('basic.street')}</Label>
          <Input
            id="street"
            aria-invalid={!!addressErrors?.street}
            aria-describedby={addressErrors?.street ? 'street-error' : undefined}
            autoComplete="street-address"
            {...register('address.street')}
          />
          <FieldError id="street-error">{addressErrors?.street?.message}</FieldError>
        </div>
        <div className="grid grid-cols-[minmax(0,6rem)_1fr] gap-3 sm:grid-cols-[minmax(0,6rem)_1fr_minmax(0,11rem)]">
          <div className="space-y-2">
            <Label htmlFor="postalCode">{t('basic.postalCode')}</Label>
            <Input
              id="postalCode"
              aria-invalid={!!addressErrors?.postalCode}
              aria-describedby={addressErrors?.postalCode ? 'postalCode-error' : undefined}
              inputMode="numeric"
              autoComplete="postal-code"
              {...register('address.postalCode')}
            />
            <FieldError id="postalCode-error">{addressErrors?.postalCode?.message}</FieldError>
          </div>
          <div className="space-y-2">
            <Label htmlFor="city">{t('basic.city')}</Label>
            <Input
              id="city"
              aria-invalid={!!addressErrors?.city}
              aria-describedby={addressErrors?.city ? 'city-error' : undefined}
              autoComplete="address-level2"
              {...register('address.city')}
            />
            <FieldError id="city-error">{addressErrors?.city?.message}</FieldError>
          </div>
          <div className="col-span-2 space-y-2 sm:col-span-1">
            <Label htmlFor="country">{t('basic.country')}</Label>
            <CountrySelect
              id="country"
              aria-invalid={!!addressErrors?.country}
              aria-describedby={addressErrors?.country ? 'country-error' : undefined}
              {...register('address.country')}
            />
            <FieldError id="country-error">{addressErrors?.country?.message}</FieldError>
          </div>
        </div>
      </fieldset>

      {parts.includes('description') && descriptionEditor}
      {children}
    </FormSection>
  );
}

/**
 * Day, start and end of the event. Most bazaars last a few hours: one day and two times,
 * the end day only for longer markets. Picking the day fills in usual times, so only the
 * hours are left to adjust. The form keeps both as datetime-local values.
 */
function EventDateFields({
  lockDates,
  usualTimes,
}: {
  lockDates: boolean;
  usualTimes?: EventTimes;
}) {
  const { t } = useTranslation('organizer');
  const {
    watch,
    setValue,
    getFieldState,
    formState: { errors },
  } = useFormContext();
  const startValue = (watch('startDate') as string | undefined) ?? '';
  const endValue = (watch('endDate') as string | undefined) ?? '';

  // Half-filled entries (a day without a time) are no value yet: they wait here
  const [draft, setDraft] = useState(() => fromValues(startValue, endValue));
  const [multiDay, setMultiDay] = useState(
    () => !!draft.endDay && !!draft.day && draft.endDay !== draft.day
  );
  // A value set from outside (draft, template, reset) wins over what waits here
  useEffect(() => {
    setDraft((current) => {
      const composed = toValues(current);
      if (composed.startDate === startValue && composed.endDate === endValue) return current;
      const next = fromValues(startValue, endValue);
      if (!startValue && !endValue && !next.day) return { ...next, day: current.day };
      return next;
    });
  }, [startValue, endValue]);
  useEffect(() => {
    if (draft.endDay && draft.day && draft.endDay !== draft.day) setMultiDay(true);
  }, [draft.day, draft.endDay]);

  const commit = (next: DateDraft) => {
    setDraft(next);
    const values = toValues(next);
    for (const name of ['startDate', 'endDate'] as const) {
      if (values[name] === (name === 'startDate' ? startValue : endValue)) continue;
      setValue(name, values[name], {
        shouldDirty: true,
        // Checked at once once the field was left before, as typed fields are
        shouldValidate: getFieldState(name).isTouched || !!errors[name],
      });
    }
  };

  const changeDay = (day: string) => {
    const usual =
      !draft.day && usualTimes ? fromValues(usualTimes.startDate, usualTimes.endDate) : undefined;
    const startTime = draft.startTime || usual?.startTime || DEFAULT_START_TIME;
    const endTime =
      draft.endTime || usual?.endTime || addToTime(startTime, DEFAULT_DURATION_MINUTES);
    // Copied from a bazaar over several days: as many again
    const days =
      usual?.day && usual.endDay
        ? Math.round((Date.parse(usual.endDay) - Date.parse(usual.day)) / 86_400_000)
        : 0;
    const endDay =
      multiDay && draft.endDay && draft.endDay > day
        ? draft.endDay
        : days > 0 && day
          ? new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10)
          : day;
    commit({ day, startTime, endTime, endDay });
  };
  const changeStartTime = (startTime: string) => {
    let endTime = draft.endTime;
    // The end keeps its distance to the start, within the same day
    if (startTime && draft.startTime && draft.endTime) {
      const [h1, m1] = draft.startTime.split(':').map(Number);
      const [h2, m2] = startTime.split(':').map(Number);
      endTime = addToTime(draft.endTime, h2 * 60 + m2 - (h1 * 60 + m1));
    } else if (startTime && !endTime) {
      endTime = addToTime(startTime, DEFAULT_DURATION_MINUTES);
    }
    commit({ ...draft, startTime, endTime });
  };
  const toggleMultiDay = (checked: boolean) => {
    setMultiDay(checked);
    if (!checked) commit({ ...draft, endDay: draft.day });
  };

  const lockProps = {
    readOnly: lockDates,
    'aria-readonly': lockDates,
  };
  const startError = errors.startDate?.message as string | undefined;
  const endError = errors.endDate?.message as string | undefined;
  // Choosing a day also fills in both times. Until then only ask for the day.
  const dayError = !draft.day ? (startError ?? endError) : undefined;
  const startTimeError = draft.day ? startError : undefined;
  const endTimeError = draft.day && (!multiDay || draft.endDay) ? endError : undefined;
  const lastDayError = multiDay && !draft.endDay ? endError : undefined;

  return (
    <fieldset className="space-y-3">
      <legend className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
        <CalendarDays className="h-4 w-4 text-primary" />
        {t('basic.when')}
        <InfoTip>{t('basic.whenHint')}</InfoTip>
        {lockDates && <LockedChip />}
      </legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="col-span-2 space-y-2 sm:col-span-1">
          <Label htmlFor="startDay">{multiDay ? t('basic.firstDay') : t('basic.day')}</Label>
          <Input
            id="startDay"
            aria-invalid={!!dayError}
            aria-describedby={dayError ? 'startDay-error' : undefined}
            type="date"
            value={draft.day}
            onChange={(e) => changeDay(e.target.value)}
            {...lockProps}
          />
          <FieldError id="startDay-error">{dayError}</FieldError>
        </div>
        <div className="space-y-2">
          <Label htmlFor="startTime">{t('basic.startTime')}</Label>
          <TimeInput
            id="startTime"
            aria-invalid={!!startTimeError}
            aria-describedby={startTimeError ? 'startTime-error' : undefined}
            value={draft.startTime}
            onChange={(v) => changeStartTime(v)}
            {...lockProps}
          />
          <FieldError id="startTime-error">{startTimeError}</FieldError>
        </div>
        <div className="space-y-2">
          <Label htmlFor="endTime">{t('basic.endTime')}</Label>
          <TimeInput
            id="endTime"
            aria-invalid={!!endTimeError}
            aria-describedby={endTimeError ? 'endTime-error' : undefined}
            value={draft.endTime}
            onChange={(v) => commit({ ...draft, endTime: v })}
            {...lockProps}
          />
          <FieldError id="endTime-error">{endTimeError}</FieldError>
        </div>
        {multiDay && (
          <div className="col-span-2 space-y-2 sm:col-span-1">
            <Label htmlFor="endDay">{t('basic.lastDay')}</Label>
            <Input
              id="endDay"
              aria-invalid={!!lastDayError}
              aria-describedby={lastDayError ? 'endDay-error' : undefined}
              type="date"
              min={draft.day || undefined}
              value={draft.endDay}
              onChange={(e) => commit({ ...draft, endDay: e.target.value })}
              {...lockProps}
            />
            <FieldError id="endDay-error">{lastDayError}</FieldError>
          </div>
        )}
      </div>
      {!lockDates && (
        <div className="flex items-center gap-2">
          <Checkbox
            id="multiDay"
            checked={multiDay}
            onCheckedChange={(checked) => toggleMultiDay(!!checked)}
          />
          <Label htmlFor="multiDay" className="cursor-pointer text-xs font-normal">
            {t('basic.multiDay')}
          </Label>
        </div>
      )}
    </fieldset>
  );
}

interface DateDraft {
  day: string;
  startTime: string;
  endTime: string;
  endDay: string;
}

function fromValues(startDate: string, endDate: string): DateDraft {
  const start = splitLocal(startDate);
  const end = splitLocal(endDate);
  return { day: start.date, startTime: start.time, endTime: end.time, endDay: end.date };
}

function toValues(draft: DateDraft): { startDate: string; endDate: string } {
  return {
    startDate: joinLocal(draft.day, draft.startTime),
    endDate: joinLocal(draft.endDay || draft.day, draft.endTime),
  };
}
