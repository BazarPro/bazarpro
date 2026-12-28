import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '../../../../../components/ui/checkbox';
import { firstOutcome, type Outcome, type Unsold } from '../../../../../lib/unsold';
import { cn, formatPrice } from '../../../../../lib/utils';

/**
 * The unsold items to hand over, each with a tick. Taking it off asks why: the seller leaves
 * it as a donation, or it is not there.
 */
export function ReturnChecklist({
  items,
  outcomes,
  onChange,
  donations,
  disabled,
}: {
  items: Unsold[];
  outcomes: Record<string, Outcome>;
  onChange: (id: string, outcome: Outcome) => void;
  /** The bazaar takes donations */
  donations: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const id = useId();
  return (
    <ul className="divide-y border-y">
      {items.map((item) => {
        const outcome = outcomes[item._id] ?? firstOutcome(item);
        const back = outcome === 'back';
        const field = `${id}-${item._id}`;
        return (
          <li key={item._id} className="py-1" data-testid="return-item">
            <div className="flex min-h-11 items-center gap-3">
              <Checkbox
                id={field}
                className="size-6"
                checked={back}
                disabled={disabled}
                onCheckedChange={(checked) =>
                  onChange(
                    item._id,
                    checked === true ? 'back' : donations && !item.missing ? 'donated' : 'missing'
                  )
                }
              />
              <label
                htmlFor={field}
                className={cn(
                  'min-w-0 flex-1 cursor-pointer py-1.5 font-medium leading-snug [overflow-wrap:anywhere]',
                  !back && 'text-muted-foreground'
                )}
              >
                {item.title}
              </label>
              <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                {formatPrice(item.price)} €
              </span>
            </div>
            {!back && (
              <div
                role="group"
                aria-label={t('settle.whyNot', { title: item.title })}
                className="flex flex-wrap gap-2 pb-2 pl-9"
              >
                {(donations ? (['donated', 'missing'] as const) : (['missing'] as const)).map(
                  (reason) => (
                    <button
                      key={reason}
                      type="button"
                      aria-pressed={outcome === reason}
                      disabled={disabled}
                      onClick={() => onChange(item._id, reason)}
                      className={cn(
                        'min-h-9 rounded-full border px-3 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring',
                        outcome === reason
                          ? 'border-primary bg-primary/10 text-primary dark:bg-primary/25 dark:text-foreground'
                          : 'border-input bg-card hover:bg-accent'
                      )}
                    >
                      {t(`settle.${reason === 'donated' ? 'staysAsDonation' : 'notThere'}`)}
                    </button>
                  )
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
