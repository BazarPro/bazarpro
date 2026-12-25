import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Notice } from '../../../../components/ui/notice';
import { reservationTimesProblem, type ReservationForm } from '../../../../lib/reservationTimes';

/** Warns below the times of the reservations, and once more before a bazaar is created. */
export function ReservationTimesNotice({ className }: { className?: string }) {
  const { t } = useTranslation('organizer');
  const problem = reservationTimesProblem(useFormContext().watch() as ReservationForm, t);
  return (
    // The live region is there from the start, so the text is read out when it appears
    <div aria-live="polite" className={problem ? className : undefined}>
      {problem && (
        <Notice variant="warning" title={t('reservationTimes.title')}>
          {problem}
        </Notice>
      )}
    </div>
  );
}
