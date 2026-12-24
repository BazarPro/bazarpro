import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ScheduleFields } from '../../../../../components/regulars/ScheduleFields';
import { scheduleAt, type ScheduleValue } from '../../../../../lib/schedule';
import { useInstanceConfig } from '../../../../../hooks/useInstanceConfig';
import { localTime } from '../../../../../lib/eventDates';
import { suggestPublication } from '../../../../../lib/publication';

/** Whether others see the new bazaar at once or from a time on (#376). */
export function PublicationChoice({
  value,
  onChange,
}: {
  value: ScheduleValue;
  onChange: (value: ScheduleValue) => void;
}) {
  const { t } = useTranslation('organizer');
  const { isSingle } = useInstanceConfig();
  const { watch } = useFormContext<{ startDate: string; visibility: string }>();
  const start = localTime(watch('startDate'));
  const approval = watch('visibility') === 'public' && !isSingle;
  return (
    <section
      aria-labelledby="publication-title"
      className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5"
      data-testid="publication-choice"
    >
      <h3 id="publication-title" className="mb-3 font-semibold">
        {t('publication.dialogTitle')}
      </h3>
      <ScheduleFields
        value={value}
        onChange={(next) =>
          onChange(
            next.when === 'later' && !next.day && !next.time
              ? scheduleAt(suggestPublication(Date.now(), start))
              : next
          )
        }
        order={['now', 'later']}
        options={{
          now: {
            title: t('publication.now'),
            hint: t(approval ? 'publication.nowApproval' : 'publication.nowCreate'),
          },
          later: { title: t('publication.later'), hint: t('publication.laterHint') },
        }}
        max={start}
      />
    </section>
  );
}
