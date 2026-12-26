import { ShoppingCart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { sharedLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import type { ChosenHelpers, Id } from '../../lib/api/types';
import { byDay, taskTime } from '../../shared/volunteers';
import { Checkbox } from '../ui/checkbox';

/** Whom a message to helpers goes to: single shifts, supply lists and the cash desk team. */
export function HelperAudience({
  eventId,
  chosen,
  onChange,
}: {
  eventId: Id<'events'>;
  chosen: ChosenHelpers;
  onChange: (chosen: ChosenHelpers) => void;
}) {
  const { t } = useTranslation('organizer', { keyPrefix: 'broadcast.helper' });
  const plan = useQuery(api.volunteers.plan, { eventId, roster: true });
  // In the order of the plan, without tasks deleted meanwhile
  const withTask = (id: string, on: boolean) =>
    (plan?.tasks ?? [])
      .map((task) => task.id)
      .filter((other) => (other === id ? on : chosen.tasks.includes(other)));
  const row = 'flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50';

  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{t('choose')}</legend>
      <div className="max-h-64 overflow-y-auto rounded-md border">
        <label className={row}>
          <Checkbox
            checked={chosen.checkoutTeam}
            onCheckedChange={(on) => onChange({ ...chosen, checkoutTeam: !!on })}
          />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 font-medium">
              <ShoppingCart aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              {t('checkoutTeam')}
            </span>
            <span className="block text-xs text-muted-foreground">{t('checkoutTeamHint')}</span>
          </span>
        </label>
        {byDay(plan?.tasks ?? [], sharedLocale()).map(({ day, tasks }) => (
          <div key={day} className="border-t">
            <p className="border-b bg-muted px-3 py-1.5 text-xs font-semibold">{day}</p>
            <ul className="divide-y">
              {tasks.map((task) => (
                <li key={task.id}>
                  <label className={row}>
                    <Checkbox
                      checked={chosen.tasks.includes(task.id)}
                      onCheckedChange={(on) =>
                        onChange({ ...chosen, tasks: withTask(task.id, !!on) })
                      }
                    />
                    <span className="min-w-0 flex-1 break-words">{task.title}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {taskTime(task, sharedLocale())} · {t('signedUp', { count: task.taken })}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
