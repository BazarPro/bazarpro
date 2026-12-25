import { useTranslation } from 'react-i18next';
import type { earlyIntake } from '../../lib/intakeTime';
import { dateLocale } from '../../i18n/format';
import { ConfirmDialog } from '../ui/confirm-dialog';

type Early = NonNullable<ReturnType<typeof earlyIntake>>;

/** "Die Abgabe beginnt erst am 13.03.": what taking in before that day does. */
export function useEarlyIntakeText() {
  const { t } = useTranslation('organizer');
  return (early: Early) =>
    t(early.dropoff ? 'early.dropoff' : 'early.bazaar', {
      date: new Date(early.opens).toLocaleDateString(dateLocale(), {
        day: '2-digit',
        month: '2-digit',
      }),
    });
}

/** Asks once before items are taken in days before the drop-off; it only asks (#490). */
export function EarlyIntakeDialog({
  early,
  open,
  onOpenChange,
  onConfirm,
}: {
  early: Early | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation('organizer');
  const text = useEarlyIntakeText();
  if (!early) return null;
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('early.title')}
      description={`${text(early)} ${t('early.text')}`}
      confirmLabel={t('early.confirm')}
      onConfirm={onConfirm}
    />
  );
}
