import { useTranslation } from 'react-i18next';
import { Label } from '../../../../../components/ui/label';
import { Switch } from '../../../../../components/ui/switch';
import { api } from '../../../../../lib/api/functions';
import { useOptionalQuery } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import { TakeOverSellers } from './TakeOverSellers';
import type { TakeOver } from '../../../../../lib/eventDraft';

/** Who comes along from the copied bazaar: its helpers at once, its sellers by invitation. */
export function TakeOverChoice({
  value,
  onChange,
}: {
  value: TakeOver;
  onChange: (value: TakeOver) => void;
}) {
  const { t } = useTranslation('organizer');
  const source = useOptionalQuery(api.invitationLists.getSource, {
    eventId: value.eventId as Id<'events'>,
  });
  const options = [
    { id: 'team', count: source?.helpers ?? 0 },
    { id: 'sellers', count: source?.sellers ?? 0 },
  ] as const;
  if (options.every(({ count }) => count === 0)) return null;
  return (
    <section
      aria-labelledby="take-over-title"
      className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5"
    >
      <h3 id="take-over-title" className="font-semibold">
        {t('wizard.takeOver.title', { event: value.title })}
      </h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {options.map(({ id, count }) =>
          count === 0 ? null : (
            <Label
              key={id}
              htmlFor={`take-over-${id}`}
              className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium leading-snug">
                  {t(`wizard.takeOver.${id}`, { count })}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t(`wizard.takeOver.${id}Hint`)}
                </span>
              </span>
              <Switch
                id={`take-over-${id}`}
                checked={value[id]}
                onCheckedChange={(checked) => onChange({ ...value, [id]: !!checked })}
              />
            </Label>
          )
        )}
      </div>
      {value.sellers && (source?.sellers ?? 0) > 0 && (
        <TakeOverSellers value={value} onChange={onChange} />
      )}
    </section>
  );
}
