import { Check, ShoppingBasket } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '../../../../../components/ui/badge';
import { sharedLocale } from '../../../../../i18n/format';
import { formatBerlinRange } from '../../../../../shared/berlinTime';
import { promiseLabel, type OwnTask } from '../../../../../shared/volunteers';

/** What a helper signed up for, beside the overview of the bazaar */
export function OwnShifts({ shifts }: { shifts: OwnTask[] }) {
  const { t } = useTranslation('volunteers');
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="rounded-2xl bg-secondary/60 p-5 dark:bg-card"
      data-testid="own-shifts"
    >
      <h2 id={id} className="mb-1 text-xl font-extrabold">
        {t('mineTitle')}
      </h2>
      <ul className="divide-y">
        {shifts.map(({ entry, task }) => (
          <li key={entry.id} className="flex flex-wrap items-center gap-2 py-3 last:pb-0">
            <div className="min-w-0 flex-1 basis-40">
              <p className="flex items-center gap-1.5 break-words font-semibold">
                {task.supplies && (
                  <ShoppingBasket className="size-4 shrink-0 text-muted-foreground" />
                )}
                {[task.title, entry.variant].filter(Boolean).join(' · ')}
              </p>
              <p className="text-sm tabular-nums text-muted-foreground">
                {formatBerlinRange(task.starts, task.ends, sharedLocale())}
              </p>
            </div>
            <Badge variant="success">
              <Check /> {t(promiseLabel(entry, task))}
            </Badge>
          </li>
        ))}
      </ul>
    </section>
  );
}
